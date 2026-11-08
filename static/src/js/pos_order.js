/** @odoo-module */

import { PosOrder } from "@point_of_sale/app/models/pos_order";
import { patch } from "@web/core/utils/patch";

patch(PosOrder.prototype, {
    setup(vals) {
        super.setup(vals);
        if (vals && vals.salesperson_id) {
            const empModel = this.models && this.models["hr.employee"];
            const empId = vals.salesperson_id.id || vals.salesperson_id;
            this.salesperson_id = (empModel && empModel.get(empId)) || vals.salesperson_id;
        } else {
            this.salesperson_id = false;
        }
    },

    getSalesperson() {
        return this.salesperson_id;
    },

    setSalesperson(employee) {
        this.salesperson_id = employee || false;
    },

    serializeForORM(opts = {}) {
        const res = super.serializeForORM(opts);
        if (res) {
            res.salesperson_id = this.salesperson_id ? (this.salesperson_id.id || this.salesperson_id) : false;
        }
        return res;
    },
});
