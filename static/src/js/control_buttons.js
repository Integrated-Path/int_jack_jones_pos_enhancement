/** @odoo-module */

import { ControlButtons } from "@point_of_sale/app/screens/product_screen/control_buttons/control_buttons";
import { SelectSalespersonButton } from "./select_salesperson_button/select_salesperson_button";
import { patch } from "@web/core/utils/patch";

ControlButtons.components = {
    ...ControlButtons.components,
    SelectSalespersonButton,
};

patch(ControlButtons.prototype, {
    get salesperson() {
        return this.currentOrder?.getSalesperson();
    },
});
