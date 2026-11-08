/** @odoo-module */

import { PosStore } from "@point_of_sale/app/services/pos_store";
import { patch } from "@web/core/utils/patch";

patch(PosStore.prototype, {
    async changeCashierWithXReport() {
        // 1. Sync pending orders first
        try {
            await this.syncAllOrders();
        } catch (error) {
            console.warn("Could not sync orders before changing cashier:", error);
        }

        // Capture current cashier name before resetting session
        const cashierName = this.accessRight?.loggedCashier?.name || this.user?.name || "";

        // 2. Print X Report / Sales Details receipt automatically
        try {
            await this.ticketPrinter.printSaleDetailsReceipt({
                webFallback: true,
                download: false,
                cashierName: cashierName,
            });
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

        // 4. Small delay to ensure the browser print dialog pops up cleanly before screen change
        await new Promise((resolve) => setTimeout(resolve, 400));

        // 5. Lock screen of POS instead of redirecting to backend
        await this.showLoginScreen();
    },
});
