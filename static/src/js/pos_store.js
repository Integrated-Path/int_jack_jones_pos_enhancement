/** @odoo-module */

import { PosStore } from "@point_of_sale/app/services/pos_store";
import { patch } from "@web/core/utils/patch";

patch(PosStore.prototype, {
    async changeCashierWithXReport() {
        // 1. Sync pending orders first
        const syncSuccess = await this.pushOrdersWithClosingPopup();
        if (!syncSuccess) {
            return;
        }

        // 2. Print Mid-Day / Shift X Report
        try {
            await this.ticketPrinter.printSaleDetailsReceipt({ webFallback: true, download: true });
        } catch (error) {
            console.error("Error printing X Report on cashier change:", error);
        }

        // 3. Reset connected cashier session
        if (this.accessRight && typeof this.accessRight.forgetConnectedCashier === "function") {
            this.accessRight.forgetConnectedCashier();
        }
        if (typeof this.resetCashier === "function") {
            this.resetCashier();
        }

        // 4. Return to backend view
        this.redirectToBackend();
    },
});

