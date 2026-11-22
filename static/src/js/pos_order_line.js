/** @odoo-module */

import { PosOrderline } from "@point_of_sale/app/models/pos_order_line";
import { patch } from "@web/core/utils/patch";

patch(PosOrderline.prototype, {
    initState() {
        super.initState(...arguments);
        if (this.uiState && this.uiState.employeeDiscountApplied === undefined) {
            this.uiState.employeeDiscountApplied = false;
        }
    },

    setQuantity(quantity, keep_price) {
        const res = super.setQuantity(...arguments);
        if (res === true && this.order_id?.pricelist_id?.is_employee_pricelist) {
            this.order_id.recomputeEmployeeDiscount();
        }
        return res;
    },

    setUnitPrice(price) {
        const res = super.setUnitPrice(...arguments);
        if (this.order_id?.pricelist_id?.is_employee_pricelist) {
            this.order_id.recomputeEmployeeDiscount();
        }
        return res;
    },
});
