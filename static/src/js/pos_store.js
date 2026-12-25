/** @odoo-module */

import { PosStore } from "@point_of_sale/app/services/pos_store";
import { _t } from "@web/core/l10n/translation";
import { patch } from "@web/core/utils/patch";

patch(PosStore.prototype, {
    _notifyEmployeeDiscountStatus(order) {
        if (!order?.pricelist_id?.is_employee_pricelist) {
            return;
        }
        const emp = order.getEmployeeForDiscount();
        if (!emp) {
            this.notification.add(
                _t("Select a customer linked to an employee to apply the Employee Pricelist discount."),
                { type: "warning" }
            );
            return;
        }
        const { hasRules, rule, maxPercent, remaining } = order.getEmployeeDiscountConfig(emp);
        if (hasRules && !rule) {
            this.notification.add(
                _t("Employee %s is not assigned to %s.", emp.name, order.pricelist_id.name),
                { type: "warning" }
            );
            return;
        }
        if (!(maxPercent > 0)) {
            this.notification.add(
                _t("Employee %s has no POS discount percentage configured.", emp.name),
                { type: "warning" }
            );
            return;
        }
        if (!(remaining > 0)) {
            this.notification.add(
                _t("Employee %s has reached their monthly discount limit.", emp.name),
                { type: "warning" }
            );
        }
    },

    async selectPricelist(pricelist) {
        await super.selectPricelist(...arguments);
        this._notifyEmployeeDiscountStatus(this.getOrder());
    },

    async setDiscountFromUI(line, val) {
        if (line) {
            line._is_pricelist_discount = false;
            line._manual_discount = true;
        }
        return await super.setDiscountFromUI(...arguments);
    },

    setPartnerToCurrentOrder(partner) {
        super.setPartnerToCurrentOrder(...arguments);
        this._notifyEmployeeDiscountStatus(this.getOrder());
    },

    async addLineToOrder(vals, order, opts = {}, configure = true) {
        const line = await super.addLineToOrder(...arguments);
        if (line && order?.pricelist_id?.is_employee_pricelist) {
            order.recomputeEmployeeDiscount();
        }
        return line;
    },

    async postSyncAllOrders(orders) {
        await super.postSyncAllOrders(...arguments);
        if (!orders?.length || !this.models?.["hr.employee"]) {
            return;
        }
        for (const syncedOrder of orders) {
            const empId =
                syncedOrder.employee_discount_employee_id?.id ||
                syncedOrder.employee_discount_employee_id;
            const usedAmount = syncedOrder.employee_discount_amount || 0;
            if (empId && usedAmount > 0 && syncedOrder.state !== "cancel") {
                const emp = this.models["hr.employee"].get(empId);
                if (emp && !syncedOrder._employeeQuotaUpdatedLocally) {
                    syncedOrder._employeeQuotaUpdatedLocally = true;
                    emp.pos_monthly_discount_used = (emp.pos_monthly_discount_used || 0) + usedAmount;
                    emp.pos_monthly_discount_remaining = Math.max(
                        0,
                        (emp.pos_monthly_discount_limit || 0) - emp.pos_monthly_discount_used
                    );
                    const plId = syncedOrder.pricelist_id?.id || syncedOrder.pricelist_id;
                    const ruleModel = this.models?.["product.pricelist.employee.rule"];
                    if (plId && ruleModel) {
                        const rule = ruleModel.getAll().find(
                            (r) =>
                                (r.pricelist_id?.id || r.pricelist_id) === plId &&
                                (r.employee_id?.id || r.employee_id) === empId
                        );
                        if (rule) {
                            rule.monthly_discount_used = (rule.monthly_discount_used || 0) + usedAmount;
                            rule.monthly_discount_remaining = Math.max(
                                0,
                                (rule.monthly_discount_limit || 0) - rule.monthly_discount_used
                            );
                        }
                    }
                }
            }
        }
    },

    async changeCashierWithXReport() {
        // 1. Sync pending orders first
        try {
            await this.syncAllOrders();
        } catch (error) {
            console.warn("Could not sync orders before changing cashier:", error);
        }

        // Capture current cashier name before resetting session
        const cashierName = this.accessRight?.loggedCashier?.name || this.user?.name || "";

        // 2. Print X Report / Sales Details receipt automatically
        try {
            await this.ticketPrinter.printSaleDetailsReceipt({
                webFallback: true,
                download: false,
                cashierName: cashierName,
            });
        } catch (error) {
            console.error("Error printing X Report on cashier change:", error);
        }

        // 3. Reset connected cashier session
        if (this.accessRight && typeof this.accessRight.forgetConnectedCashier === "function") {
            this.accessRight.forgetConnectedCashier();
        }
        if (typeof this.resetCashier === "function") {
            this.resetCashier();
        }

        // 4. Small delay to ensure the browser print dialog pops up cleanly before screen change
        await new Promise((resolve) => setTimeout(resolve, 400));

        // 5. Lock screen of POS instead of redirecting to backend
        await this.showLoginScreen();
    },
});
