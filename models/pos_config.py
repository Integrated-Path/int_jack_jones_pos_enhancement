# -*- coding: utf-8 -*-
from odoo import models, fields


class PosConfig(models.Model):
    _inherit = 'pos.config'

    dashboard_cash_balance = fields.Monetary(
        string='Cash Balance',
        compute='_compute_dashboard_balances',
        currency_field='currency_id',
    )
    dashboard_credit_balance = fields.Monetary(
        string='Credit Balance',
        compute='_compute_dashboard_balances',
        currency_field='currency_id',
    )

    def _compute_dashboard_balances(self):
        PosSession = self.env['pos.session']
        PosPayment = self.env['pos.payment']
        for config in self:
            currency = config.currency_id
            active_session = config.current_session_id
            if active_session and active_session.state != 'closed':
                cash_balance = config._get_session_cash_balance(active_session)
                target_session = active_session
            else:
                cash_balance = config.current_cash_register_balance or 0.0
                target_session = PosSession.search(
                    [('config_id', '=', config.id), ('state', '=', 'closed')],
                    order='stop_at desc, id desc',
                    limit=1,
                )

            credit_balance = 0.0
            if target_session:
                bank_payments = PosPayment.search([
                    ('session_id', '=', target_session.id),
                    ('payment_method_id.type', '=', 'bank'),
                    ('pos_order_id.state', 'in', ['paid', 'done', 'invoiced']),
                ])
                credit_balance = sum(bank_payments.mapped('amount'))

            config.dashboard_cash_balance = currency.round(cash_balance) if currency else cash_balance
            config.dashboard_credit_balance = currency.round(credit_balance) if currency else credit_balance

    def _get_session_cash_balance(self, session):
        """Compute live cash balance for an open/active POS session."""
        if session.config_id.cash_control:
            try:
                closing_data = session.get_closing_control_data()
                default_cash = closing_data.get('default_cash_details') or {}
                if 'amount' in default_cash:
                    return default_cash['amount']
            except Exception:
                pass

        opening = session.opening_balance or 0.0
        cash_payments = self.env['pos.payment'].search([
            ('session_id', '=', session.id),
            ('payment_method_id.type', '=', 'cash'),
            ('pos_order_id.state', 'in', ['paid', 'done', 'invoiced']),
        ])
        cash_sales = sum(cash_payments.mapped('amount'))
        cash_moves = sum(session.bank_statement_line_ids.mapped('amount'))
        return opening + cash_sales + cash_moves
