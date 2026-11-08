/** @odoo-module */

import { ClosePosPopup } from "@point_of_sale/app/components/popups/closing_popup/closing_popup";
import { patch } from "@web/core/utils/patch";

patch(ClosePosPopup.prototype, {
    async changeCashier() {
        if (typeof this.cancel === "function") {
            this.cancel();
        }
        await this.pos.changeCashierWithXReport();
    },
});
