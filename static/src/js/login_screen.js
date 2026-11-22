/** @odoo-module */

import { LoginScreen } from "@point_of_sale/app/screens/login_screen/login_screen";
import { patch } from "@web/core/utils/patch";
import { useBarcodeReader } from "@point_of_sale/app/hooks/barcode_reader_hook";
import { PriceCheckerPopup } from "./price_checker_popup";

patch(LoginScreen.prototype, {
    setup() {
        super.setup(...arguments);
        this._priceCheckerBarcodeHandler = null;

        const cbMap = {
            product: this._onPriceCheckerBarcode.bind(this),
            gs1: this._onPriceCheckerGs1.bind(this),
        };
        if (this.pos.config.module_pos_hr) {
            cbMap.cashier = this.barcodeCashierAction.bind(this);
        }

        // Register after pos_hr.LoginScreen so exclusiveCbMap retains cashier badge login
        // while also routing product scans to PriceCheckerPopup when open.
        useBarcodeReader(cbMap, this.pos.router.currentScreen() === "LoginScreen");
    },

    _onPriceCheckerBarcode(code) {
        if (this._priceCheckerBarcodeHandler) {
            return this._priceCheckerBarcodeHandler(code);
        }
    },

    _onPriceCheckerGs1(parsedResults) {
        if (!this._priceCheckerBarcodeHandler || !Array.isArray(parsedResults)) {
            return;
        }
        const productCode = parsedResults.find((el) => el.type === "product");
        if (productCode) {
            return this._priceCheckerBarcodeHandler(productCode);
        }
    },

    openPriceChecker() {
        this.dialog.add(PriceCheckerPopup, {
            registerBarcodeHandler: (handler) => {
                this._priceCheckerBarcodeHandler = handler;
            },
            unregisterBarcodeHandler: () => {
                this._priceCheckerBarcodeHandler = null;
            },
        });
    },
});
