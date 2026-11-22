/** @odoo-module */

import { _t } from "@web/core/l10n/translation";
import { Component, onWillUnmount, proxy, signal, useProps, t } from "@odoo/owl";
import { Dialog } from "@web/core/dialog/dialog";
import { usePos } from "@point_of_sale/app/hooks/pos_hook";
import { useAutofocus, useService } from "@web/core/utils/hooks";
import { normalize } from "@web/core/l10n/utils";

export class PriceCheckerPopup extends Component {
    static template = "int_jack_jones_pos_enhancement.PriceCheckerPopup";
    static components = { Dialog };
    props = useProps({
        close: t.function(),
        registerBarcodeHandler: t.function().optional(),
        unregisterBarcodeHandler: t.function().optional(),
    });

    setup() {
        this.pos = usePos();
        this.sound = useService("mail.sound_effects");
        this.searchInputRef = signal.ref();
        useAutofocus({ ref: this.searchInputRef });

        this.state = proxy({
            searchQuery: "",
            results: [],
            selectedProduct: null,
            productInfo: null,
            loadingInfo: false,
            notFoundMessage: "",
        });

        this.props.registerBarcodeHandler?.(this.onBarcodeScan.bind(this));
        onWillUnmount(() => {
            this.props.unregisterBarcodeHandler?.();
        });
    }

    get pricelist() {
        return this.pos.config.pricelist_id || false;
    }

    getProductPrice(product) {
        if (!product) {
            return 0;
        }
        const taxDetails = product.getTaxDetails({ pricelist: this.pricelist });
        return this.pos.config.iface_tax_included === "total"
            ? taxDetails.total_included
            : taxDetails.total_excluded;
    }

    formatPrice(amount) {
        return this.pos.formatCurrency(amount);
    }

    _searchLocalProducts(query) {
        const trimmed = (query || "").trim();
        if (!trimmed) {
            return [];
        }
        const normalizedQuery = normalize(trimmed);
        const allProducts = this.pos.models["product.product"].getAll();
        const matches = allProducts.filter(
            (p) => p.available_in_pos !== false && p.searchString.includes(normalizedQuery)
        );
        matches.sort((a, b) => {
            const aExact = a.barcode === trimmed || a.default_code === trimmed ? 0 : 1;
            const bExact = b.barcode === trimmed || b.default_code === trimmed ? 0 : 1;
            if (aExact !== bExact) {
                return aExact - bExact;
            }
            return (a.display_name || "").localeCompare(b.display_name || "");
        });
        return matches.slice(0, 20);
    }

    onSearchInput(ev) {
        this.state.searchQuery = ev.target.value;
        this.state.notFoundMessage = "";
        this.state.results = this._searchLocalProducts(this.state.searchQuery);
    }

    async onSearchKeydown(ev) {
        if (ev.key === "Enter") {
            ev.preventDefault();
            await this.submitSearch();
        }
    }

    clearSearch() {
        this.state.searchQuery = "";
        this.state.results = [];
        this.state.notFoundMessage = "";
        this.searchInputRef.el?.focus();
    }

    async submitSearch() {
        const trimmed = (this.state.searchQuery || "").trim();
        if (!trimmed) {
            this.state.results = [];
            this.state.notFoundMessage = "";
            return;
        }

        let results = this._searchLocalProducts(trimmed);
        if (!results.length) {
            try {
                await this.pos.loadNewProducts([
                    "|",
                    "|",
                    ["product_variant_ids.barcode", "=", trimmed],
                    ["default_code", "ilike", trimmed],
                    ["name", "ilike", trimmed],
                ]);
                results = this._searchLocalProducts(trimmed);
            } catch (error) {
                console.warn("PriceCheckerPopup: RPC product search failed:", error);
            }
        }

        this.state.results = results;
        const exactMatch = results.find(
            (p) => p.barcode === trimmed || p.default_code === trimmed
        );
        if (exactMatch) {
            await this.selectProduct(exactMatch);
        } else if (results.length === 1) {
            await this.selectProduct(results[0]);
        } else if (!results.length) {
            this.state.selectedProduct = null;
            this.state.productInfo = null;
            this.state.notFoundMessage = _t("No product found for \"%s\".", trimmed);
        } else {
            this.state.notFoundMessage = "";
        }
    }

    async _findProductByBarcode(barcode) {
        let product = this.pos.models["product.product"].getBy("barcode", barcode);
        if (!product) {
            const uom = this.pos.models["product.uom"]?.getBy("barcode", barcode);
            product = uom && uom.product_id;
        }

        const strippedBarcode = /^0\d+$/.test(barcode) ? String(parseInt(barcode, 10)) : null;
        if (!product && strippedBarcode) {
            product = this.pos.models["product.product"].getBy("barcode", strippedBarcode);
            if (!product) {
                const uom = this.pos.models["product.uom"]?.getBy("barcode", strippedBarcode);
                product = uom && uom.product_id;
            }
        }

        if (!product) {
            const barcodesToSearch = strippedBarcode ? [barcode, strippedBarcode] : [barcode];
            try {
                await this.pos.loadNewProducts([
                    ["product_variant_ids.barcode", "in", barcodesToSearch],
                ]);
                product =
                    this.pos.models["product.product"].getBy("barcode", barcode) ||
                    (strippedBarcode &&
                        this.pos.models["product.product"].getBy("barcode", strippedBarcode));
            } catch (error) {
                console.warn("PriceCheckerPopup: RPC barcode lookup failed:", error);
            }
        }
        return product;
    }

    async onBarcodeScan(code) {
        const barcode = code?.base_code || code?.code;
        if (!barcode) {
            return;
        }
        this.state.searchQuery = barcode;
        const product = await this._findProductByBarcode(barcode);
        if (!product) {
            this.sound.play("scan-error");
            this.state.selectedProduct = null;
            this.state.productInfo = null;
            this.state.results = [];
            this.state.notFoundMessage = _t("No product found for barcode \"%s\".", barcode);
            return;
        }
        this.sound.play("beep");
        this.state.results = [product];
        await this.selectProduct(product);
    }

    async selectProduct(product) {
        this.state.selectedProduct = product;
        this.state.notFoundMessage = "";
        this.state.productInfo = null;
        this.state.loadingInfo = true;

        try {
            const price = product.getPrice(this.pricelist, 1, 0, false, product);
            const info = await this.pos.data.call(
                "product.template",
                "get_product_info_pos",
                [[product.product_tmpl_id.id], price, 1, this.pos.config.id, product.id]
            );
            if (this.state.selectedProduct?.id === product.id) {
                this.state.productInfo = info;
            }
        } catch (error) {
            console.warn("PriceCheckerPopup: could not load product stock/info:", error);
        } finally {
            if (this.state.selectedProduct?.id === product.id) {
                this.state.loadingInfo = false;
            }
        }
    }
}
