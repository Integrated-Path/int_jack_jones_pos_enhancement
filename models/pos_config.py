# -*- coding: utf-8 -*-
from odoo import models, fields


class PosConfig(models.Model):
    _inherit = 'pos.config'

    def _get_opening_balance(self):
        """Read the live posted GL balance of the POS Cash journal's default account
        so opening cash automatically reflects cash transfers (or untransferred cash)."""
        self.ensure_one()
        cash_pm = self.sudo()._get_cash_payment_method()
        if not cash_pm or not cash_pm.journal_id or not cash_pm.journal_id.default_account_id:
            return super()._get_opening_balance()

        journal = cash_pm.journal_id.sudo()
        company = journal.company_id
        domain = [
            ('account_id', '=', journal.default_account_id.id),
            ('company_id', '=', company.id),
            ('parent_state', '=', 'posted'),
        ]
        if journal.currency_id and journal.currency_id != company.currency_id:
            domain.append(('currency_id', '=', journal.currency_id.id))
            agg = 'amount_currency:sum'
        else:
            agg = 'balance:sum'

        res = self.env['account.move.line'].sudo()._read_group(domain, aggregates=[agg])
        balance = (res[0][0] or 0.0) if res else 0.0
        currency = journal.currency_id or company.currency_id
        return currency.round(balance) if currency else balance

    dashboard_cash_payment = fields.Monetary(
        string='Payment in Cash',
        compute='_compute_dashboard_balances',
        currency_field='currency_id',
    )
    dashboard_card_payment = fields.Monetary(
        string='Payment in Card',
        compute='_compute_dashboard_balances',
        currency_field='currency_id',
    )
    # Kept for backward compatibility
    dashboard_cash_balance = fields.Monetary(
        string='Dashboard Cash Balance',
        compute='_compute_dashboard_balances',
        currency_field='currency_id',
    )
    dashboard_credit_balance = fields.Monetary(
        string='Dashboard Credit Balance',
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
                target_session = active_session
            else:
                target_session = PosSession.search(
                    [('config_id', '=', config.id), ('state', '=', 'closed')],
                    order='stop_at desc, id desc',
                    limit=1,
                )

            cash_payment = 0.0
            card_payment = 0.0
            if target_session:
                cash_payments = PosPayment.search([
                    ('session_id', '=', target_session.id),
                    ('payment_method_id.type', '=', 'cash'),
                    ('pos_order_id.state', 'in', ['paid', 'done', 'invoiced']),
                ])
                cash_payment = sum(cash_payments.mapped('amount'))

                bank_payments = PosPayment.search([
                    ('session_id', '=', target_session.id),
                    ('payment_method_id.type', '=', 'bank'),
                    ('pos_order_id.state', 'in', ['paid', 'done', 'invoiced']),
                ])
                card_payment = sum(bank_payments.mapped('amount'))

            rounded_cash = currency.round(cash_payment) if currency else cash_payment
            rounded_card = currency.round(card_payment) if currency else card_payment

            config.dashboard_cash_payment = rounded_cash
            config.dashboard_card_payment = rounded_card
            config.dashboard_cash_balance = rounded_cash
            config.dashboard_credit_balance = rounded_card
