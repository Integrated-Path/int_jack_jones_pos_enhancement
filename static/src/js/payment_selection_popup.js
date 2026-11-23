/** @odoo-module */

import { _t } from "@web/core/l10n/translation";
import { Component, useProps, t } from "@odoo/owl";
import { Dialog } from "@web/core/dialog/dialog";

export class PaymentSelectionPopup extends Component {
    static template = "int_jack_jones_pos_enhancement.PaymentSelectionPopup";
    static components = { Dialog };
    props = useProps({
        title: t.string().optional(_t("Select Payment Method")),
        order: t.object().optional(),
        totalDue: t.string().optional(),
        paymentMethods: t.array().optional([]),
        onSelect: t.function().optional(),
        close: t.function(),
    });

    get title() {
        return this.props.title || _t("Select Payment Method");
    }

    get totalDue() {
        return this.props.totalDue || "";
    }

    get paymentMethods() {
        return this.props.paymentMethods || [];
    }

    getMethodIconClass(method) {
        const type = method.type || "";
        const name = (method.name || "").toLowerCase();
        if (type === "cash" || name.includes("cash")) {
            return "fa fa-money text-success";
        }
        if (type === "bank" || name.includes("card") || name.includes("bank") || name.includes("knet") || name.includes("visa")) {
            return "fa fa-credit-card text-primary";
        }
        if (type === "pay_later" || name.includes("account") || name.includes("customer")) {
            return "fa fa-user text-warning";
        }
        return "fa fa-university text-info";
    }

    getMethodBtnClass(method) {
        const type = method.type || "";
        const name = (method.name || "").toLowerCase();
        if (type === "cash" || name.includes("cash")) {
            return "btn-outline-success border-2";
        }
        if (type === "bank" || name.includes("card") || name.includes("bank")) {
            return "btn-outline-primary border-2";
        }
        return "btn-outline-secondary border-2";
    }

    async selectMethod(method) {
        if (this.props.onSelect) {
            await this.props.onSelect(method);
        }
        this.props.close();
    }
}
