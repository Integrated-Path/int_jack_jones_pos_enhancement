/** @odoo-module */

import { ControlButtons } from "@point_of_sale/app/screens/product_screen/control_buttons/control_buttons";
import { SelectionPopup } from "@point_of_sale/app/components/popups/selection_popup/selection_popup";
import { makeAwaitable } from "@point_of_sale/app/utils/make_awaitable_dialog";
import { _t } from "@web/core/l10n/translation";
import { patch } from "@web/core/utils/patch";

patch(ControlButtons.prototype, {
    get salesperson() {
        return this.currentOrder?.salesperson_id;
    },

    async clickSelectSalesperson() {
        if (!this.currentOrder) {
            return;
        }

        let employees = [];
        if (this.pos.models && this.pos.models["hr.employee"]) {
            employees = this.pos.models["hr.employee"].getAll().filter((emp) => emp.active !== false);
        }

        if (!employees.length) {
            try {
                const companyId = this.pos.company?.id;
                const domain = companyId ? [["company_id", "=", companyId], ["active", "=", true]] : [["active", "=", true]];
                employees = await this.pos.data.searchRead("hr.employee", domain, ["id", "name"]);
            } catch (err) {
                console.error("Could not fetch employees for salesperson:", err);
            }
        }

        const currentSalesperson = this.currentOrder.salesperson_id;
        const currentSalespersonId = currentSalesperson?.id || currentSalesperson;

        const selectionList = employees.map((emp) => ({
            id: emp.id,
            label: emp.name,
            isSelected: currentSalespersonId === emp.id,
            item: emp,
        }));

        selectionList.unshift({
            id: null,
            label: _t("None / Clear"),
            isSelected: !currentSalespersonId,
            item: null,
        });

        const selectedEmployee = await makeAwaitable(this.dialog, SelectionPopup, {
            title: _t("Select Salesperson"),
            list: selectionList,
        });

        if (selectedEmployee !== undefined) {
            this.currentOrder.salesperson_id = selectedEmployee || false;
        }
    },
});
