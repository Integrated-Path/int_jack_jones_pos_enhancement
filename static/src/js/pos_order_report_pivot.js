/** @odoo-module */

import { signal } from "@odoo/owl";
import { download } from "@web/core/network/download";
import { _t } from "@web/core/utils/translation";
import { useService } from "@web/core/utils/hooks";
import { patch } from "@web/core/utils/patch";
import { PivotRenderer } from "@web/views/pivot/pivot_renderer";

const PRODUCT_TITLE_RE = /^(?:\[([^\]]+)\]\s*)?(.*?)(?:\s*\(([^)]+)\))?\s*$/;

function parseProductTitleFallback(title) {
    const raw = (title || "").trim();
    const match = raw.match(PRODUCT_TITLE_RE);
    if (!match) {
        return { reference: "", name: raw, size: "", color: "" };
    }
    const reference = (match[1] || "").trim();
    const name = (match[2] || "").trim();
    const attrsRaw = (match[3] || "").trim();
    let size = "";
    let color = "";
    if (attrsRaw) {
        const parts = attrsRaw
            .split(",")
            .map((p) => p.trim())
            .filter(Boolean);
        if (parts.length === 1) {
            size = parts[0];
        } else if (parts.length >= 2) {
            size = parts[0];
            color = parts.slice(1).join(", ");
        }
    }
    return { reference, name, size, color };
}

patch(PivotRenderer.prototype, {
    setup() {
        super.setup(...arguments);
        this.orm = useService("orm");
        this._productPartsCache = new Map();
        this._productPartsPending = new Set();
        this.productPartsVersion = signal(0);
        this._fetchMissingProductParts();
    },

    onWillUpdateProps() {
        super.onWillUpdateProps(...arguments);
        this._fetchMissingProductParts();
    },

    get isProductDecoupled() {
        return (
            this.model?.metaData?.resModel === "report.pos.order" &&
            Array.isArray(this.model?.metaData?.fullRowGroupBys) &&
            this.model.metaData.fullRowGroupBys.includes("product_id")
        );
    },

    isProductRow(row) {
        if (!this.isProductDecoupled || !row || !row.indent) {
            return false;
        }
        const fieldName = this.model.metaData.fullRowGroupBys[row.indent - 1];
        return fieldName === "product_id";
    },

    getProductRowId(row) {
        if (!this.isProductRow(row)) {
            return null;
        }
        const val = row.groupId?.[0]?.[row.indent - 1];
        return typeof val === "number" ? val : null;
    },

    getProductParts(row) {
        // Subscribe to signal so view re-renders when exact attribute metadata arrives
        this.productPartsVersion();
        const prodId = this.getProductRowId(row);
        if (prodId && this._productPartsCache.has(prodId)) {
            return this._productPartsCache.get(prodId);
        }
        return parseProductTitleFallback(row?.title);
    },

    _fetchMissingProductParts() {
        if (!this.isProductDecoupled || !this.table?.rows) {
            return;
        }
        const missingIds = [];
        for (const row of this.table.rows) {
            const prodId = this.getProductRowId(row);
            if (
                prodId &&
                !this._productPartsCache.has(prodId) &&
                !this._productPartsPending.has(prodId)
            ) {
                missingIds.push(prodId);
                this._productPartsPending.add(prodId);
            }
        }
        if (!missingIds.length) {
            return;
        }
        this.orm
            .call("report.pos.order", "get_product_pivot_columns", [missingIds])
            .then((data) => {
                let updated = false;
                for (const pid of missingIds) {
                    this._productPartsPending.delete(pid);
                    const info = data?.[String(pid)];
                    if (info) {
                        this._productPartsCache.set(pid, info);
                        updated = true;
                    }
                }
                if (updated) {
                    this.productPartsVersion.set(this.productPartsVersion() + 1);
                }
            })
            .catch(() => {
                for (const pid of missingIds) {
                    this._productPartsPending.delete(pid);
                }
            });
    },

    onDownloadButtonClicked() {
        if (!this.isProductDecoupled) {
            return super.onDownloadButtonClicked(...arguments);
        }
        if (this.model.getTableWidth() > 16384) {
            throw new Error(
                _t(
                    "For Excel compatibility, data cannot be exported if there are more than 16384 columns.\n\nTip: try to flip axis, filter further or reduce the number of measures."
                )
            );
        }
        const table = this.model.exportData();
        table.decoupled_product_columns = [
            _t("Reference"),
            _t("Product Name"),
            _t("Size"),
            _t("Colour"),
        ];
        const renderedRows = this.table?.rows || [];
        if (Array.isArray(table.rows)) {
            table.rows.forEach((expRow, idx) => {
                const uiRow = renderedRows[idx];
                if (uiRow && this.isProductRow(uiRow)) {
                    const parts = this.getProductParts(uiRow);
                    expRow.product_cols = [
                        parts.reference || "",
                        parts.name || "",
                        parts.size || "",
                        parts.color || "",
                    ];
                }
            });
        }
        download({
            url: "/web/pivot/export_xlsx",
            data: { data: new Blob([JSON.stringify(table)], { type: "application/json" }) },
        });
    },
});
