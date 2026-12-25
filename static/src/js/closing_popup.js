/** @odoo-module */

import { ClosePosPopup } from "@point_of_sale/app/components/popups/closing_popup/closing_popup";
import { patch } from "@web/core/utils/patch";

patch(ClosePosPopup.prototype, {
    getInitialState() {
        const initialState = super.getInitialState(...arguments);
        // Require the cashier to physically count and enter the exact cash amount
        if (this.pos.config.cash_control && this.props.default_cash_details) {
            const defaultCashId = this.props.default_cash_details.id;
            if (initialState.payments[defaultCashId]) {
                initialState.payments[defaultCashId].counted = "0";
            }
        }
        // Always pre-fill non-cash payment methods (e.g. V/M Card) with their expected POS total
        for (const pm of this.props.non_cash_payment_methods || []) {
            initialState.payments[pm.id] = {
                counted: this.pos.formatCurrency(pm.amount || 0, this.pos.config.currency_id.id, {
                    noSymbol: true,
                }),
            };
        }
        return initialState;
    },

    async changeCashier() {
        if (typeof this.cancel === "function") {
            this.cancel();
        }
        await this.pos.changeCashierWithXReport();
    },

    async closeSession() {
        this.pos.accessRight.forgetConnectedCashier();
        const syncSuccess = await this.pos.pushOrdersWithClosingPopup();
        if (!syncSuccess) {
            return;
        }

        try {
            const context = {
                device_identifier: this.pos.device.identifier,
            };
            const amountByPaymentMethod = Object.entries(this.state.payments).reduce(
                (acc, [id, { counted }]) => {
                    acc[id] = this.pos.parseCurrency(counted);
                    return acc;
                },
                {}
            );
            const response = await this.pos.data.call(
                "pos.session",
                "close_session_from_ui",
                [this.pos.session.id, amountByPaymentMethod],
                { context }
            );
            if (!response.status) {
                return this.handleClosingError(response);
            }

            this.pos.session.state = "closed";
            try {
                await this.postCloseSession();
                const cashierName =
                    this.pos.accessRight?.loggedCashier?.name ||
                    this.pos.user?.name ||
                    "";
                await this.pos.ticketPrinter.printSaleDetailsReceipt({
                    webFallback: true,
                    download: false,
                    cashierName: cashierName,
                });
            } catch (error) {
                console.error("Error printing Z Report on session close:", error);
            } finally {
                // Ensure browser print dialog or kiosk spooling finishes before router.close() navigates away
                await new Promise((resolve) => setTimeout(resolve, 800));
                this.pos.resetCashier();
                this.pos.router.close();
            }
        } finally {
            localStorage.removeItem(`pos.session.${odoo.pos_config_id}`);
        }
    },
});
