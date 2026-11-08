/** @odoo-module */

import { BurgerMenuDialog } from "@point_of_sale/app/components/navbar/burger_menu/burger_menu_dialog";
import { patch } from "@web/core/utils/patch";

patch(BurgerMenuDialog.prototype, {
    async changeCashier() {
        this.props.close();
        await this.pos.changeCashierWithXReport();
    },
});

