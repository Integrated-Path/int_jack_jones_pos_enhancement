/** @odoo-module */

import { PosOrder } from "@point_of_sale/app/models/pos_order";
import { patch } from "@web/core/utils/patch";

patch(PosOrder.prototype, {
    initState() {
        super.initState(...arguments);
        if (this.uiState && this.uiState.employeeDiscountApplied === undefined) {
            this.uiState.employeeDiscountApplied = false;
        }
    },

    getSalesperson() {
        return this.salesperson_id;
    },

    setSalesperson(employee) {
        this.salesperson_id = employee || false;
    },

    getEmployeeForDiscount() {
        const partner = this.partner_id;
        if (!partner || !this.models?.["hr.employee"]) {
            return null;
        }
        const partnerId = partner.id;
        return (
            this.models["hr.employee"].getAll().find((emp) => {
                if (emp.active === false) {
                    return false;
                }
                const discountPartnerId =
                    emp.pos_discount_partner_id?.id || emp.pos_discount_partner_id;
                const workContactId = emp.work_contact_id?.id || emp.work_contact_id;
                const userPartnerId = emp.user_id?.partner_id?.id || emp.user_id?.partner_id;
                return (
                    discountPartnerId === partnerId ||
                    workContactId === partnerId ||
                    userPartnerId === partnerId
                );
            }) || null
        );
    },

    _clearEmployeeDiscount() {
        if (this.uiState?.employeeDiscountApplied) {
            for (const line of this.lines) {
                if (line.uiState?.employeeDiscountApplied) {
                    line.setDiscount(0);
                    line.uiState.employeeDiscountApplied = false;
                }
            }
            this.uiState.employeeDiscountApplied = false;
        }
        this.employee_discount_employee_id = false;
        this.employee_discount_amount = 0;
    },

    getEmployeeDiscountConfig(emp) {
        if (!emp || !this.pricelist_id?.is_employee_pricelist) {
            return { hasRules: false, rule: null, maxPercent: 0, remaining: 0 };
        }
        const pricelistId = this.pricelist_id.id;
        const ruleModel = this.models?.["product.pricelist.employee.rule"];
        const allRules = ruleModel ? ruleModel.getAll() : [];
        const pricelistRules = allRules.filter(
            (r) => (r.pricelist_id?.id || r.pricelist_id) === pricelistId
        );
        if (pricelistRules.length > 0) {
            const rule = pricelistRules.find(
                (r) => (r.employee_id?.id || r.employee_id) === emp.id
            );
            if (!rule) {
                return { hasRules: true, rule: null, maxPercent: 0, remaining: 0 };
            }
            return {
                hasRules: true,
                rule,
                maxPercent: Math.min(Math.max(rule.discount_percent || 0, 0), 100),
                remaining: Math.max(rule.monthly_discount_remaining || 0, 0),
            };
        }
        return {
            hasRules: false,
            rule: null,
            maxPercent: Math.min(Math.max(emp.pos_discount_percent || 0, 0), 100),
            remaining: Math.max(emp.pos_monthly_discount_remaining || 0, 0),
        };
    },

    recomputeEmployeeDiscount() {
        if (this._recomputingEmployeeDiscount) {
            return;
        }
        this._recomputingEmployeeDiscount = true;
        try {
            if (!this.pricelist_id?.is_employee_pricelist) {
                this._clearEmployeeDiscount();
                return;
            }

            const emp = this.getEmployeeForDiscount();
            const { maxPercent, remaining } = this.getEmployeeDiscountConfig(emp);

            if (!emp || maxPercent <= 0 || remaining <= 0) {
                this._clearEmployeeDiscount();
                if (emp) {
                    this.employee_discount_employee_id = emp;
                }
                return;
            }

            const eligibleLines = this.lines.filter(
                (line) => !line.isTipLine() && !line.isGlobalDiscountLine() && line.qty > 0
            );
            if (!eligibleLines.length) {
                this.employee_discount_employee_id = emp;
                this.employee_discount_amount = 0;
                return;
            }

            const totalBeforeDiscount = eligibleLines.reduce(
                (sum, line) => sum + (line.prices?.no_discount_total_included || 0),
                0
            );
            if (totalBeforeDiscount <= 0) {
                this._clearEmployeeDiscount();
                this.employee_discount_employee_id = emp;
                return;
            }

            const desiredDiscount = totalBeforeDiscount * (maxPercent / 100);
            let effectivePercent = maxPercent;
            if (desiredDiscount > remaining) {
                effectivePercent = Math.floor(((remaining / totalBeforeDiscount) * 100) * 10000) / 10000;
            }
            effectivePercent = Math.min(Math.max(effectivePercent, 0), 100);

            for (const line of eligibleLines) {
                line.setDiscount(effectivePercent);
                if (line.uiState) {
                    line.uiState.employeeDiscountApplied = true;
                }
            }

            let totalDiscount = eligibleLines.reduce(
                (sum, line) => sum + (line.prices?.discount_amount || 0),
                0
            );
            if (this.currency) {
                totalDiscount = this.currency.round(totalDiscount);
            }

            if (totalDiscount > remaining && effectivePercent > 0) {
                effectivePercent = Math.max(0, Math.floor((effectivePercent - 0.01) * 10000) / 10000);
                for (const line of eligibleLines) {
                    line.setDiscount(effectivePercent);
                }
                totalDiscount = eligibleLines.reduce(
                    (sum, line) => sum + (line.prices?.discount_amount || 0),
                    0
                );
                if (this.currency) {
                    totalDiscount = this.currency.round(totalDiscount);
                }
            }

            if (this.uiState) {
                this.uiState.employeeDiscountApplied = true;
            }
            this.employee_discount_employee_id = emp;
            this.employee_discount_amount = totalDiscount;
        } finally {
            this._recomputingEmployeeDiscount = false;
        }
    },

    setPricelist(pricelist) {
        for (const line of this.lines || []) {
            if (line.price_type === "original") {
                line._manual_discount = false;
            }
        }
        const res = super.setPricelist(...arguments);
        this.recomputeEmployeeDiscount();
        return res;
    },

    updatePricelistAndFiscalPosition(newPartner) {
        const currentPricelist = this.pricelist_id;
        const res = super.updatePricelistAndFiscalPosition(...arguments);
        // Keep Employee Pricelist if already selected and new partner has no explicit pricelist
        if (
            currentPricelist?.is_employee_pricelist &&
            (!newPartner || !newPartner.property_product_pricelist)
        ) {
            this.setPricelist(currentPricelist);
        }
        return res;
    },

    _findEmployeePricelistFor(emp) {
        if (!emp) {
            return null;
        }
        const pricelistModel = this.models?.["product.pricelist"];
        const ruleModel = this.models?.["product.pricelist.employee.rule"];
        const allRules = ruleModel ? ruleModel.getAll() : [];
        for (const r of allRules) {
            const ruleEmpId = r.employee_id?.id || r.employee_id;
            if (ruleEmpId !== emp.id) {
                continue;
            }
            const plId = r.pricelist_id?.id || r.pricelist_id;
            const pl = pricelistModel?.get(plId) || (r.pricelist_id?.id ? r.pricelist_id : null);
            if (pl?.is_employee_pricelist) {
                return pl;
            }
        }
        if ((emp.pos_discount_percent || 0) > 0) {
            const pricelists = pricelistModel?.getAll() || [];
            const fallbackPl = pricelists.find(
                (pl) =>
                    pl.is_employee_pricelist &&
                    !allRules.some((r) => (r.pricelist_id?.id || r.pricelist_id) === pl.id)
            );
            if (fallbackPl) {
                return fallbackPl;
            }
        }
        return null;
    },

    setPartner(partner) {
        const res = super.setPartner(...arguments);
        const emp = this.getEmployeeForDiscount();
        if (emp) {
            if (!this.pricelist_id?.is_employee_pricelist) {
                const empPricelist = this._findEmployeePricelistFor(emp);
                if (empPricelist) {
                    this.setPricelist(empPricelist);
                }
            }
        } else if (this.pricelist_id?.is_employee_pricelist) {
            this.setPricelist(this.config.pricelist_id || false);
        }
        this.recomputeEmployeeDiscount();
        return res;
    },

    removeOrderline(line, deep = true) {
        const res = super.removeOrderline(...arguments);
        this.recomputeEmployeeDiscount();
        return res;
    },
});
