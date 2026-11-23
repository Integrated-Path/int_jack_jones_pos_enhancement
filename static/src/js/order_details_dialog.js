/** @odoo-module */

import { OrderDetailsDialog } from "@point_of_sale/app/screens/ticket_screen/order_details_dialog/order_details_dialog";
import { patch } from "@web/core/utils/patch";
import { useService } from "@web/core/utils/hooks";
import { _t } from "@web/core/l10n/translation";
import { PaymentSelectionPopup } from "./payment_selection_popup";

patch(OrderDetailsDialog.prototype, {
    setup() {
        super.setup(...arguments);
        this.dialog = useService("dialog");
        this.notification = useService("notification");
    },

    get isManagerUser() {
        const cashier = this.pos.accessRight?.loggedCashier;
        if (cashier && cashier._role) {
            return cashier._role === "manager";
        }
        return this.pos.user?._role === "manager";
    },

    get canManagerChangePayment() {
        const order = this.props.order;
        if (!order || typeof order.id !== "number") {
            return false;
        }
        if (order.state !== "paid") {
            return false;
        }
        // Only allowed in the currently open session
        const currentSession = this.pos.session;
        if (!currentSession || currentSession.state !== "opened") {
            return false;
        }
        const orderSessionId = order.session_id?.id || order.raw?.session_id || order.session_id;
        if (orderSessionId !== currentSession.id) {
            return false;
        }
        return this.isManagerUser;
    },

    openChangePaymentMethodPopup() {
        const order = this.props.order;
        if (!this.canManagerChangePayment) {
            this.notification.add(
                _t("Only a POS Manager can change payment methods for paid orders in the currently open session."),
                { type: "warning" }
            );
            return;
        }

        const methods = (this.pos.config.paymentMethods || []).filter(
            (pm) => pm.type !== "pay_later" || Boolean(order.partner_id)
        );
        if (!methods.length) {
            return;
        }

        const employeeId = this.pos.config.module_pos_hr
            ? this.pos.accessRight?.loggedCashier?.id || false
            : false;

        this.dialog.add(PaymentSelectionPopup, {
            title: _t("Change Payment Method"),
            order,
            totalDue: this.formatCurrency(order.amount_total),
            paymentMethods: methods,
            onSelect: async (method) => {
                try {
                    const result = await this.pos.data.call(
                        "pos.order",
                        "action_pos_change_payment_method",
                        [[order.id], method.id, employeeId]
                    );
                    // Remove old local payment records and load new ones from server
                    for (const oldPayment of [...order.payment_ids]) {
                        oldPayment.delete();
                    }
                    const newPaymentIds = (result?.payments || []).map((p) => p.id).filter(Boolean);
                    if (newPaymentIds.length) {
                        await this.pos.data.read("pos.payment", newPaymentIds);
                    }
                    if (result) {
                        order.amount_paid = result.amount_paid;
                        order.amount_return = result.amount_return;
                    }
                    this.notification.add(
                        _t("Payment method changed to %s.", method.name),
                        { type: "success" }
                    );
                } catch (error) {
                    const msg = error?.data?.message || error?.message || _t("Could not change payment method.");
                    this.notification.add(msg, { type: "danger" });
                }
            },
        });
    },
});
