/** @odoo-module */

import { PosTicketPrinterPlugin } from "@point_of_sale/app/plugins/pos_ticket_printer_plugin";
import { patch } from "@web/core/utils/patch";

patch(PosTicketPrinterPlugin.prototype, {
    getOrderReceiptData(order, options) {
        const result = super.getOrderReceiptData(...arguments);
        if (result && result.extra_data && order) {
            const sp = order.salesperson_id;
            if (sp) {
                result.extra_data.salesperson_name = sp.name || sp;
            }
        }
        return result;
    },

    async printSaleDetailsReceipt({ webFallback = true, download = false, cashierName = "" } = {}) {
        const generator = this.getGenerator({ models: this.data.models });
        const sessionId = this.session?.id || odoo.pos_session_id;
        const saleDetails = await this.data.call(
            "report.point_of_sale.report_saledetails",
            "get_sale_details",
            [false, false, false, [sessionId]]
        );
        const data = generator.generateSaleDetailsData(saleDetails);

        if (data && data.extra_data) {
            data.extra_data.report_title = this.session?.state === "closed" ? "Z Report" : "X Report";
            data.extra_data.opening_balance = generator.formatCurrency(saleDetails.opening_balance ?? 0);
            data.extra_data.cash_sales = generator.formatCurrency(saleDetails.cash_sales ?? 0);
            data.extra_data.cash_moves_total = generator.formatCurrency(saleDetails.cash_moves_total ?? 0);
            data.extra_data.has_cash_moves = Boolean(saleDetails.cash_moves_total && saleDetails.cash_moves_total !== 0);
            data.extra_data.current_cash_balance = generator.formatCurrency(saleDetails.current_cash_balance ?? 0);
            data.extra_data.has_drawer_balance = true;
            data.extra_data.session_name = this.session?.name || saleDetails.session_name || "";
            // Safe cashier name retrieval (never call this.pos as it does not exist on Plugin)
            data.extra_data.cashier_name = cashierName || this.session?.user_id?.name || "";
        }

        const reportPrefix = this.session?.state === "closed" ? "Z REPORT" : "X REPORT";
        const now = new Date();
        const yyyy = now.getFullYear();
        const mm = String(now.getMonth() + 1).padStart(2, "0");
        const dd = String(now.getDate()).padStart(2, "0");
        const dateStr = `${yyyy}-${mm}-${dd}`;
        const rawSessionName = (this.session?.name || saleDetails.session_name || "").replace(/\//g, " ").trim();
        const configName = (this.config?.name || "").replace(/\//g, " ").trim();
        const sessionLabel =
            configName && !rawSessionName.toLowerCase().includes(configName.toLowerCase())
                ? `${configName} ${rawSessionName}`.trim()
                : rawSessionName;
        const printFileTitle = `${reportPrefix} ${dateStr} SESSION ${sessionLabel}`.trim();
        const originalDocTitle = document.title;
        document.title = printFileTitle;

        const iframe = await this.generateIframe("point_of_sale.pos_sale_details_receipt", data);
        try {
            if (iframe?.contentDocument) {
                iframe.contentDocument.title = printFileTitle;
            }
        } catch (_) {}
        // Force download=false so it always prints automatically (on both hardware printer and browser web fallback)
        // rather than trying to generate a silent PNG download which is blocked on session closing
        const printResult = await this.printWithFallback({ iframe, webFallback: true, download: false });

        // Wait for browser print dialog or kiosk spooling so callers don't navigate away immediately
        await new Promise((resolve) => {
            let finished = false;
            const finish = () => {
                if (!finished) {
                    finished = true;
                    document.title = originalDocTitle;
                    window.removeEventListener("afterprint", finish);
                    resolve();
                }
            };
            window.addEventListener("afterprint", finish, { once: true });
            try {
                if (iframe?.contentWindow) {
                    iframe.contentWindow.addEventListener("afterprint", finish, { once: true });
                }
            } catch (_) {}
            setTimeout(finish, 1000);
        });

        return printResult;
    },
});
