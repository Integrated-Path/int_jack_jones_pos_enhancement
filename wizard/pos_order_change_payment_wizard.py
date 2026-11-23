# -*- coding: utf-8 -*-
from odoo import api, fields, models, _
from odoo.exceptions import ValidationError


class PosOrderChangePaymentWizard(models.TransientModel):
    _name = 'pos.order.change.payment.wizard'
    _description = 'Change POS Order Payment Method Wizard'

    order_id = fields.Many2one(
        'pos.order',
        string='POS Order',
        required=True,
        readonly=True,
    )
    session_id = fields.Many2one(
        'pos.session',
        string='Session',
        related='order_id.session_id',
        readonly=True,
    )
    config_id = fields.Many2one(
        'pos.config',
        string='Point of Sale',
        related='order_id.config_id',
        readonly=True,
    )
    currency_id = fields.Many2one(
        'res.currency',
        related='order_id.currency_id',
        readonly=True,
    )
    amount_total = fields.Monetary(
        string='Order Total',
        related='order_id.amount_total',
        currency_field='currency_id',
        readonly=True,
    )
    allowed_payment_method_ids = fields.Many2many(
        'pos.payment.method',
        related='config_id.payment_method_ids',
        readonly=True,
    )
    current_payment_summary = fields.Char(
        string='Current Payment(s)',
        compute='_compute_current_payment_summary',
        readonly=True,
    )
    line_ids = fields.One2many(
        'pos.order.change.payment.wizard.line',
        'wizard_id',
        string='New Payment(s)',
    )
    new_total_amount = fields.Monetary(
        string='New Total',
        currency_field='currency_id',
        compute='_compute_totals',
    )
    difference_amount = fields.Monetary(
        string='Difference',
        currency_field='currency_id',
        compute='_compute_totals',
    )
    reason = fields.Char(
        string='Reason / Note',
        help='Optional note recorded in the order chatter for audit tracking.',
    )

    @api.depends('order_id', 'order_id.payment_ids')
    def _compute_current_payment_summary(self):
        for wiz in self:
            if not wiz.order_id or not wiz.order_id.payment_ids:
                wiz.current_payment_summary = ''
                continue
            parts = []
            for p in wiz.order_id.payment_ids.filtered(lambda l: not l.is_change):
                parts.append(f"{p.payment_method_id.name}: {p.amount:,.2f}")
            wiz.current_payment_summary = ', '.join(parts)

    @api.depends('line_ids.amount', 'amount_total')
    def _compute_totals(self):
        for wiz in self:
            new_total = sum(wiz.line_ids.mapped('amount'))
            wiz.new_total_amount = new_total
            wiz.difference_amount = (wiz.amount_total or 0.0) - new_total

    @api.model
    def default_get(self, fields_list):
        res = super().default_get(fields_list)
        order_id = res.get('order_id') or self.env.context.get('default_order_id') or self.env.context.get('active_id')
        if order_id and 'line_ids' in fields_list:
            order = self.env['pos.order'].browse(order_id)
            if order.exists():
                non_change_payments = order.payment_ids.filtered(lambda p: not p.is_change)
                if len(non_change_payments) == 1:
                    # Single payment: pre-fill with exact order total (net of any cash change)
                    res['line_ids'] = [(0, 0, {
                        'payment_method_id': non_change_payments[0].payment_method_id.id,
                        'amount': order.amount_total,
                    })]
                elif non_change_payments:
                    # Multiple/split payments: net out any change from cash line if present
                    change_amount = sum(order.payment_ids.filtered(lambda p: p.is_change).mapped('amount'))
                    lines_vals = []
                    remaining_change = change_amount
                    for p in non_change_payments:
                        amt = p.amount
                        if remaining_change and p.payment_method_id.type == 'cash':
                            amt += remaining_change  # change is negative
                            remaining_change = 0.0
                        lines_vals.append((0, 0, {
                            'payment_method_id': p.payment_method_id.id,
                            'amount': amt,
                        }))
                    res['line_ids'] = lines_vals
                else:
                    default_pm = order.config_id.payment_method_ids[:1]
                    if default_pm:
                        res['line_ids'] = [(0, 0, {
                            'payment_method_id': default_pm.id,
                            'amount': order.amount_total,
                        })]
        return res

    def action_confirm(self):
        self.ensure_one()
        self.order_id._check_can_change_payment_method()
        if not self.line_ids:
            raise ValidationError(_("Please add at least one payment line."))
        new_payment_vals = [
            {
                'payment_method_id': line.payment_method_id.id,
                'amount': line.amount,
            }
            for line in self.line_ids
        ]
        self.order_id._apply_payment_method_change(
            new_payment_vals,
            reason=self.reason,
            changed_by_name=self.env.user.name,
        )
        return {'type': 'ir.actions.act_window_close'}


class PosOrderChangePaymentWizardLine(models.TransientModel):
    _name = 'pos.order.change.payment.wizard.line'
    _description = 'Change POS Order Payment Method Wizard Line'

    wizard_id = fields.Many2one(
        'pos.order.change.payment.wizard',
        string='Wizard',
        required=True,
        ondelete='cascade',
    )
    currency_id = fields.Many2one(
        'res.currency',
        related='wizard_id.currency_id',
        readonly=True,
    )
    allowed_payment_method_ids = fields.Many2many(
        'pos.payment.method',
        related='wizard_id.allowed_payment_method_ids',
        readonly=True,
    )
    payment_method_id = fields.Many2one(
        'pos.payment.method',
        string='Payment Method',
        required=True,
        domain="[('id', 'in', allowed_payment_method_ids)]",
    )
    amount = fields.Monetary(
        string='Amount',
        currency_field='currency_id',
        required=True,
    )
