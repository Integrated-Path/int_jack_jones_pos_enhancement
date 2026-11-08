/** @odoo-module */

import { Component, useProps, t } from "@odoo/owl";
import { usePos } from "@point_of_sale/app/hooks/pos_hook";
import { useService } from "@web/core/utils/hooks";
import { _t } from "@web/core/l10n/translation";
import { makeAwaitable } from "@point_of_sale/app/utils/make_awaitable_dialog";
import { SelectionPopup } from "@point_of_sale/app/components/popups/selection_popup/selection_popup";

export class SelectSalespersonButton extends Component {
    static template = "int_jack_jones_pos_enhancement.SelectSalespersonButton";
    props = useProps({
        salesperson: t.any().optional(),
    });

    setup() {
        this.pos = usePos();
        this.ui = useService("ui");
        this.dialog = useService("dialog");
    }

    get currentOrder() {
        return this.pos.getOrder();
    }

    async clickSelectSalesperson() {
        if (!this.currentOrder) {
            return;
        }

        // Retrieve employees loaded in the POS cache
        let employees = [];
        if (this.pos.models && this.pos.models["hr.employee"]) {
            employees = this.pos.models["hr.employee"].getAll().filter((emp) => emp.active !== false);
        }

        // Fallback: fetch from backend ORM if not preloaded
        if (!employees.length) {
            try {
                const companyId = this.pos.company?.id;
                const domain = companyId ? [["company_id", "=", companyId], ["active", "=", true]] : [["active", "=", true]];
                employees = await this.pos.data.searchRead("hr.employee", domain, ["id", "name"]);
            } catch (err) {
                console.error("Could not fetch employees for salesperson:", err);
            }
        }

        const currentSalesperson = this.currentOrder.getSalesperson();

        const selectionList = employees.map((emp) => ({
            id: emp.id,
            label: emp.name,
            isSelected: currentSalesperson && (currentSalesperson.id === emp.id || currentSalesperson === emp.id),
            item: emp,
        }));

        selectionList.unshift({
            id: null,
            label: _t("None / Clear"),
            isSelected: !currentSalesperson,
            item: null,
        });

        const selectedEmployee = await makeAwaitable(this.dialog, SelectionPopup, {
            title: _t("Select Salesperson"),
            list: selectionList,
        });

        if (selectedEmployee !== undefined) {
            this.currentOrder.setSalesperson(selectedEmployee);
        }
    }
}
