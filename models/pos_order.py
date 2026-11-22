# -*- coding: utf-8 -*-
from odoo import models, fields, api, _
from odoo.exceptions import ValidationError


class PosOrder(models.Model):
    _inherit = 'pos.order'

    salesperson_id = fields.Many2one(
        'hr.employee',
        string="Salesperson",
        help="Employee who acted as the salesperson for this order.",
        tracking=True,
    )
    employee_discount_employee_id = fields.Many2one(
        'hr.employee',
        string="Discount Employee",
        readonly=True,
        copy=False,
        help="Employee whose monthly discount quota was applied to this order.",
    )
    employee_discount_amount = fields.Monetary(
        string="Employee Discount Amount",
        currency_field='currency_id',
        readonly=True,
        copy=False,
        default=0.0,
        help="Total employee discount amount applied on this order.",
    )

    @api.model
    def _normalize_m2o_id(self, value):
        if isinstance(value, dict):
            return value.get('id', False)
        if isinstance(value, (list, tuple)):
            return value[0] if value else False
        return value or False

    def _process_order(self, order, existing_order):
        order['salesperson_id'] = self._normalize_m2o_id(order.get('salesperson_id'))
        emp_id = self._normalize_m2o_id(order.get('employee_discount_employee_id'))
        order['employee_discount_employee_id'] = emp_id
        discount_amount = float(order.get('employee_discount_amount') or 0.0)
        order['employee_discount_amount'] = discount_amount

        if emp_id and discount_amount > 0.0:
            employee = self.env['hr.employee'].sudo().browse(emp_id)
            if not employee.exists():
                raise ValidationError(_("The selected discount employee does not exist."))
            pricelist_id = self._normalize_m2o_id(order.get('pricelist_id'))
            pricelist = self.env['product.pricelist'].sudo().browse(pricelist_id) if pricelist_id else self.env['product.pricelist']
            if pricelist and pricelist.employee_rule_ids:
                rule = pricelist.employee_rule_ids.filtered(lambda r: r.employee_id.id == emp_id)[:1]
                if not rule:
                    raise ValidationError(_(
                        "%(employee)s is not assigned to %(pricelist)s.",
                        employee=employee.name,
                        pricelist=pricelist.name,
                    ))
                remaining = rule.monthly_discount_remaining
            else:
                remaining = employee.pos_monthly_discount_remaining
            if existing_order and existing_order.employee_discount_employee_id.id == emp_id:
                remaining += max(0.0, existing_order.employee_discount_amount or 0.0)
            if discount_amount > remaining + 0.01:
                raise ValidationError(_(
                    "Employee discount (%(amount).2f) exceeds %(employee)s's remaining monthly quota (%(remaining).2f).",
                    amount=discount_amount,
                    employee=employee.name,
                    remaining=remaining,
                ))

        return super()._process_order(order, existing_order)
