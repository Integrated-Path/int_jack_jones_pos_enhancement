/** @odoo-module */

import { TicketScreen } from "@point_of_sale/app/screens/ticket_screen/ticket_screen";
import { patch } from "@web/core/utils/patch";
import { useService } from "@web/core/utils/hooks";
import { _t } from "@web/core/l10n/translation";
import { roundDecimals } from "@web/core/utils/numbers";
import { PaymentSelectionPopup } from "./payment_selection_popup";

patch(TicketScreen.prototype, {
    setup() {
        super.setup(...arguments);
        this.notification = useService("notification");
    },

    _isPaymentLoyaltyLine(line) {
        if (!line) {
            return false;
        }
        if (typeof this._isEWalletGiftCard === "function" && this._isEWalletGiftCard(line)) {
            return true;
        }
        const programType =
            line.reward_id?.program_id?.program_type || line.coupon_id?.program_id?.program_type;
        if (["gift_card", "ewallet"].includes(programType)) {
            return true;
        }
        return Boolean(
            line.payment_program_id ||
                line.coupon_id?.program_id?.is_payment_program ||
                line.reward_id?.program_id?.is_payment_program
        );
    },

    _isOrderLevelPromoDiscountLine(line) {
        if (!line || this._isPaymentLoyaltyLine(line)) {
            return false;
        }
        const isRewardOrGlobal = Boolean(
            line.is_reward_line || (typeof line.isGlobalDiscountLine === "function" && line.isGlobalDiscountLine())
        );
        if (!isRewardOrGlobal) {
            return false;
        }
        const subtotal = line.price_subtotal_incl ?? (line.qty || 0) * (line.price_unit || 0);
        return subtotal < 0 || (line.price_unit || 0) < 0;
    },

    _getOrderPromoDiscountRatio(order) {
        if (!order?.lines?.length) {
            return 0;
        }
        let totalOrderDiscount = 0;
        let eligibleBaseTotal = 0;

        for (const line of order.lines) {
            if (this._isOrderLevelPromoDiscountLine(line)) {
                const sub = line.price_subtotal_incl ?? (line.qty || 0) * (line.price_unit || 0);
                totalOrderDiscount += Math.abs(sub);
            } else if (
                !line.is_reward_line &&
                !(typeof line.isTipLine === "function" && line.isTipLine()) &&
                !(typeof line.isGlobalDiscountLine === "function" && line.isGlobalDiscountLine()) &&
                !this._isPaymentLoyaltyLine(line) &&
                (line.qty || 0) > 0
            ) {
                const sub = line.price_subtotal_incl ?? 0;
                if (sub > 0) {
                    eligibleBaseTotal += sub;
                }
            }
        }

        if (totalOrderDiscount <= 0 || eligibleBaseTotal <= 0) {
            return 0;
        }
        return Math.min(Math.max(totalOrderDiscount / eligibleBaseTotal, 0), 1);
    },

    _getRefundableDetails(partner, order) {
        const details = super._getRefundableDetails(...arguments);
        const ratio = this._getOrderPromoDiscountRatio(order);
        if (ratio > 0) {
            // Skip separate order-level promotion/reward discount lines because their
            // discount is prorated proportionally onto each refunded product line.
            return details.filter((d) => !this._isOrderLevelPromoDiscountLine(d.line));
        }
        return details;
    },

    getRefundLinesDetails(refundDetail, destinationOrder) {
        const vals = super.getRefundLinesDetails(...arguments);
        const refundLine = refundDetail?.line;
        const originOrder = refundLine?.order_id;
        if (
            !refundLine ||
            !originOrder ||
            refundLine.is_reward_line ||
            this._isOrderLevelPromoDiscountLine(refundLine) ||
            this._isPaymentLoyaltyLine(refundLine) ||
            (typeof refundLine.isTipLine === "function" && refundLine.isTipLine())
        ) {
            return vals;
        }

        const ratio = this._getOrderPromoDiscountRatio(originOrder);
        if (ratio > 0) {
            const discountDigits =
                this.pos.models["decimal.precision"]?.find((dp) => dp.name === "Discount")
                    ?.digits ?? 2;
            const baseDisc = vals.discount || 0;
            const combinedPct = (1 - (1 - baseDisc / 100) * (1 - ratio)) * 100;
            vals.discount = Math.min(Math.max(roundDecimals(combinedPct, Math.max(discountDigits, 2)), 0), 100);
        }
        return vals;
    },

    async onDoRefund() {
        await super.onDoRefund(...arguments);
        const destOrder = this.pos.getOrder();
        if (destOrder?.is_refund) {
            // Ensure no order-level promotion reward lines were auto-added to the refund order
            const strayRewardLines = [...(destOrder.lines || [])].filter((l) =>
                this._isOrderLevelPromoDiscountLine(l)
            );
            for (const rl of strayRewardLines) {
                rl.delete();
            }
        }
    },

    get isManagerUser() {
        const cashier = this.pos.accessRight?.loggedCashier;
        if (cashier && cashier._role) {
            return cashier._role === "manager";
        }
        return this.pos.user?._role === "manager";
    },

    canManagerChangePayment(order) {
        if (!order || typeof order.id !== "number") {
            return false;
        }
        if (order.state !== "paid") {
            return false;
        }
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

    onClickChangePaymentMethod(order) {
        if (!this.canManagerChangePayment(order)) {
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
            totalDue: this.pos.formatCurrency(order.amount_total),
            paymentMethods: methods,
            onSelect: async (method) => {
                try {
                    const result = await this.pos.data.call(
                        "pos.order",
                        "action_pos_change_payment_method",
                        [[order.id], method.id, employeeId]
                    );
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
