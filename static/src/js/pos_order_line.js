/** @odoo-module */

import { PosOrderline } from "@point_of_sale/app/models/pos_order_line";
import { patch } from "@web/core/utils/patch";
import { roundDecimals, floatIsZero } from "@web/core/utils/numbers";

patch(PosOrderline.prototype, {
    setup(vals) {
        super.setup(...arguments);
        if (
            this.product_id &&
            this.order_id &&
            !this.order_id.pricelist_id?.is_employee_pricelist &&
            !this.is_reward_line &&
            (!this.price_type || this.price_type === "original") &&
            this.discount > 0
        ) {
            const standardPrice = this._getStandardUnitPrice();
            const pricelistPrice = this._getPricelistUnitPrice();
            if (standardPrice > 0 && pricelistPrice < standardPrice) {
                const discountDigits = this._getDiscountDecimalPrecision();
                const expectedDisc = roundDecimals(
                    ((standardPrice - pricelistPrice) / standardPrice) * 100,
                    discountDigits
                );
                if (floatIsZero(this.discount - expectedDisc, discountDigits)) {
                    this._is_pricelist_discount = true;
                }
            }
        }
    },

    initState() {
        super.initState(...arguments);
        if (this.uiState && this.uiState.employeeDiscountApplied === undefined) {
            this.uiState.employeeDiscountApplied = false;
        }
    },

    _getDiscountDecimalPrecision() {
        return (
            this.models?.["decimal.precision"]?.find((dp) => dp.name === "Discount")?.digits ?? 2
        );
    },

    _getStandardUnitPrice() {
        const basePrice = this.product_id?.lst_price ?? this.product_id?.list_price ?? 0;
        return basePrice + (this.getPriceExtra() || 0);
    },

    _getPricelistUnitPrice() {
        if (!this.product_id || !this.order_id) {
            return 0;
        }
        const productTemplate = this.product_id.product_tmpl_id || this.product_id;
        return productTemplate.getPrice(
            this.order_id.pricelist_id,
            this.getQuantity(),
            this.getPriceExtra(),
            false,
            this.product_id
        );
    },

    setOptions(options) {
        if (options?.code && options.code.type === "price") {
            this.price_type = "manual";
        }
        super.setOptions(...arguments);
    },

    setQuantity(quantity, keep_price) {
        const res = super.setQuantity(...arguments);
        if (res === true && this.order_id?.pricelist_id?.is_employee_pricelist) {
            this.order_id.recomputeEmployeeDiscount();
        }
        return res;
    },

    setUnitPrice(price) {
        if (
            this.price_type === "original" &&
            this.product_id &&
            this.order_id &&
            !this.order_id.pricelist_id?.is_employee_pricelist &&
            !this.is_reward_line &&
            !this.isPartOfCombo() &&
            !this.isTipLine() &&
            !this.refunded_orderline_id
        ) {
            const standardPrice = this._getStandardUnitPrice();
            const pricelistPrice = this._getPricelistUnitPrice();

            if (standardPrice > 0 && pricelistPrice < standardPrice) {
                super.setUnitPrice(standardPrice);
                if (!this._manual_discount) {
                    const discountDigits = this._getDiscountDecimalPrecision();
                    const rawDiscount = ((standardPrice - pricelistPrice) / standardPrice) * 100;
                    const discountPct = roundDecimals(rawDiscount, discountDigits);
                    this._is_pricelist_discount = true;
                    this.setDiscount(discountPct);
                }
                return;
            } else if (this._is_pricelist_discount) {
                super.setUnitPrice(pricelistPrice);
                this._is_pricelist_discount = false;
                this.setDiscount(0);
                return;
            }
        }

        if (this.price_type === "manual" && this._is_pricelist_discount) {
            this._is_pricelist_discount = false;
            this.setDiscount(0);
        }

        const res = super.setUnitPrice(...arguments);
        if (this.order_id?.pricelist_id?.is_employee_pricelist) {
            this.order_id.recomputeEmployeeDiscount();
        }
        return res;
    },

    displayDiscountPolicy() {
        if (this._is_pricelist_discount || this.discount > 0) {
            return "with_discount";
        }
        return super.displayDiscountPolicy(...arguments);
    },

    canBeMergedWith(orderline) {
        if (
            this._is_pricelist_discount &&
            orderline._is_pricelist_discount &&
            this.price_type === "original" &&
            orderline.price_type === "original"
        ) {
            const isSameCustomerNote =
                (Boolean(orderline.getCustomerNote()) === false &&
                    Boolean(this.getCustomerNote()) === false) ||
                orderline.getCustomerNote() === this.getCustomerNote();

            return (
                !this.skip_change &&
                orderline.getNote() === this.getNote() &&
                this.getProduct().id === orderline.getProduct().id &&
                this.isPosGroupable() &&
                floatIsZero(
                    (this.getPriceExtra() || 0) - (orderline.getPriceExtra() || 0),
                    this.currency.decimal_places
                ) &&
                !this.isLotTracked() &&
                this.full_product_name === orderline.full_product_name &&
                isSameCustomerNote &&
                !this.refunded_orderline_id &&
                !orderline.isPartOfCombo()
            );
        }
        return super.canBeMergedWith(...arguments);
    },
});
