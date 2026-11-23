# -*- coding: utf-8 -*-
from markupsafe import Markup

from odoo import models, fields, api, _
from odoo.exceptions import AccessError, UserError, ValidationError
from odoo.tools import formatLang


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
    can_change_payment_method = fields.Boolean(
        string="Can Change Payment Method",
        compute='_compute_can_change_payment_method',
    )

    @api.depends('state', 'session_id.state', 'account_move')
    def _compute_can_change_payment_method(self):
        is_manager = self.env.user.has_group('point_of_sale.group_pos_manager')
        for order in self:
            order.can_change_payment_method = bool(
                is_manager
                and order.state == 'paid'
                and order.session_id.state == 'opened'
                and not order.account_move
            )

    def _check_can_change_payment_method(self, employee_id=False):
        self.ensure_one()
        config = self.session_id.config_id

        # 1. Manager authorization check
        is_authorized = False
        if employee_id and config.module_pos_hr:
            employee = self.env['hr.employee'].sudo().browse(int(employee_id))
            if employee.exists():
                manager_group_id = config.group_pos_manager_id.id
                is_user_manager = bool(
                    employee.user_id and manager_group_id in employee.user_id.all_group_ids.ids
                )
                is_config_manager = employee.id in config.manager_employee_ids.ids
                is_authorized = is_user_manager or is_config_manager
        else:
            is_authorized = self.env.user.has_group('point_of_sale.group_pos_manager')

        if not is_authorized:
            raise AccessError(_("Only a POS Manager is allowed to change the payment method of an order."))

        # 2. Session must currently be open
        if self.session_id.state != 'opened':
            raise UserError(_(
                "Payment method can only be changed while the order's POS session (%(session)s) is currently open.",
                session=self.session_id.name,
            ))

        # 3. Order must be paid and not posted/invoiced
        if self.state != 'paid' or self.account_move:
            raise UserError(_(
                "Payment method can only be changed for paid orders that have not been posted or invoiced."
            ))

    def _apply_payment_method_change(self, new_payment_vals, reason=False, changed_by_name=False):
        """Replace payment lines on a paid order in an open session and log in chatter."""
        self.ensure_one()
        if not new_payment_vals:
            raise ValidationError(_("At least one payment line is required."))

        currency = self.currency_id
        allowed_methods = self.session_id.config_id.payment_method_ids
        PaymentMethod = self.env['pos.payment.method']

        total_new_amount = 0.0
        validated_vals = []
        for vals in new_payment_vals:
            pm_id = vals.get('payment_method_id')
            amount = float(vals.get('amount') or 0.0)
            pm = PaymentMethod.browse(pm_id)
            if not pm.exists() or pm not in allowed_methods:
                raise ValidationError(_(
                    "Payment method '%(method)s' is not allowed for POS '%(config)s'.",
                    method=pm.name or pm_id,
                    config=self.session_id.config_id.name,
                ))
            if pm.type == 'pay_later' and not self.partner_id:
                raise ValidationError(_("A customer must be set on the order to pay with a customer account."))
            total_new_amount += amount
            validated_vals.append((pm, amount))

        if currency.compare_amounts(total_new_amount, self.amount_total) != 0:
            raise ValidationError(_(
                "Total new payment amount (%(new_total)s) must match the order total (%(order_total)s).",
                new_total=formatLang(self.env, total_new_amount, currency_obj=currency),
                order_total=formatLang(self.env, self.amount_total, currency_obj=currency),
            ))

        # Capture old payments for audit log
        old_payments = self.payment_ids.filtered(lambda p: not p.is_change)
        old_summary = ', '.join(
            f"{p.payment_method_id.name} ({formatLang(self.env, p.amount, currency_obj=currency)})"
            for p in old_payments
        ) or _("None")
        payment_date = self.payment_ids[:1].payment_date or fields.Datetime.now()

        # Replace payments (sudo after manager verification so POS HR manager employees can execute)
        order_sudo = self.sudo()
        order_sudo.payment_ids.unlink()
        PosPayment = self.env['pos.payment'].sudo()
        created_payments = PosPayment
        for pm, amount in validated_vals:
            created_payments |= PosPayment.create({
                'pos_order_id': order_sudo.id,
                'payment_method_id': pm.id,
                'amount': amount,
                'payment_date': payment_date,
                'is_change': False,
            })

        order_sudo.write({
            'amount_paid': total_new_amount,
            'amount_return': 0.0,
        })

        new_summary = ', '.join(
            f"{pm.name} ({formatLang(self.env, amount, currency_obj=currency)})"
            for pm, amount in validated_vals
        )
        actor = changed_by_name or self.env.user.name
        body = Markup("<p><b>%s</b> %s</p><ul><li><b>%s:</b> %s</li><li><b>%s:</b> %s</li>%s</ul>") % (
            _("Payment method changed by"),
            actor,
            _("Previous"),
            old_summary,
            _("New"),
            new_summary,
            Markup("<li><b>%s:</b> %s</li>") % (_("Reason"), reason) if reason else Markup(""),
        )
        order_sudo.message_post(body=body)
        return created_payments

    def action_open_change_payment_wizard(self):
        self.ensure_one()
        self._check_can_change_payment_method()
        return {
            'name': _('Change Payment Method'),
            'type': 'ir.actions.act_window',
            'res_model': 'pos.order.change.payment.wizard',
            'view_mode': 'form',
            'target': 'new',
            'context': {
                'default_order_id': self.id,
            },
        }

    def action_pos_change_payment_method(self, new_payment_method_id, employee_id=False, reason=False):
        """RPC endpoint for POS Manager to change payment method on an order in the open session."""
        self.ensure_one()
        self._check_can_change_payment_method(employee_id=employee_id)
        changed_by_name = self.env.user.name
        if employee_id:
            emp = self.env['hr.employee'].sudo().browse(int(employee_id))
            if emp.exists():
                changed_by_name = emp.name

        created_payments = self._apply_payment_method_change(
            [{'payment_method_id': int(new_payment_method_id), 'amount': self.amount_total}],
            reason=reason,
            changed_by_name=changed_by_name,
        )
        payment_fields = self.env['pos.payment']._load_pos_data_fields(self.config_id)
        return {
            'payments': created_payments.read(payment_fields, load=False),
            'amount_paid': self.amount_paid,
            'amount_return': self.amount_return,
        }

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
