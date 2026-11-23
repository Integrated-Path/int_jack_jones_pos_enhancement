/** @odoo-module */

import { PaymentScreen } from "@point_of_sale/app/screens/payment_screen/payment_screen";
import { patch } from "@web/core/utils/patch";
import { onWillUpdateProps } from "@odoo/owl";
import { _t } from "@web/core/l10n/translation";
import { PaymentSelectionPopup } from "./payment_selection_popup";

patch(PaymentScreen.prototype, {
    setup() {
        super.setup(...arguments);
        this._paymentSelectionPopupActive = false;
        this._autoPopupDismissedOrderUuid = null;

        onWillUpdateProps((nextProps) => {
            if (nextProps.orderUuid !== this.props.orderUuid) {
                this._autoPopupDismissedOrderUuid = null;
                setTimeout(() => {
                    this.checkAutoPaymentSelectionPopup();
                }, 100);
            }
        });
    },

    onMounted() {
        super.onMounted(...arguments);
        setTimeout(() => {
            this.checkAutoPaymentSelectionPopup();
        }, 100);
    },

    checkAutoPaymentSelectionPopup() {
        const order = this.currentOrder;
        if (!order || order.finalized) {
            return;
        }
        if (this.paymentLines.length > 0) {
            return;
        }
        if (this._autoPopupDismissedOrderUuid === order.uuid) {
            return;
        }
        this.showPaymentMethodSelectionPopup();
    },

    showPaymentMethodSelectionPopup() {
        if (this._paymentSelectionPopupActive) {
            return;
        }
        const methods = this.displayedPaymentMethods && this.displayedPaymentMethods.length
            ? this.displayedPaymentMethods
            : this.payment_methods_from_config || [];

        if (!methods.length) {
            return;
        }

        const order = this.currentOrder;
        const totalDue = order
            ? this.pos.formatCurrency(order.totalDue)
            : "";

        this._paymentSelectionPopupActive = true;
        this.dialog.add(PaymentSelectionPopup, {
            title: _t("Select Payment Method"),
            order,
            totalDue,
            paymentMethods: methods,
            onSelect: async (method) => {
                await this.addNewPaymentLine(method);
            },
            close: () => {
                this._paymentSelectionPopupActive = false;
                if (order) {
                    this._autoPopupDismissedOrderUuid = order.uuid;
                }
            },
        });
    },

    async onClickValidate(args = {}) {
        if (this.paymentLines.length === 0) {
            // Prevent accidental validation with Cash when users click Validate without selecting payment
            this.showPaymentMethodSelectionPopup();
            return;
        }
        await super.onClickValidate(...arguments);
    },
});
