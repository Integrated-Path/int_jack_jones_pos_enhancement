# -*- coding: utf-8 -*-
from odoo import models, api


class ReportSaleDetails(models.AbstractModel):
    _inherit = 'report.point_of_sale.report_saledetails'

    @api.model
    def get_sale_details(self, date_start=False, date_stop=False, config_ids=False, session_ids=False, **kwargs):
        res = super().get_sale_details(date_start, date_stop, config_ids, session_ids, **kwargs)

        if session_ids:
            sessions = self.env['pos.session'].browse(session_ids).exists()
            if sessions:
                session = sessions[0]
                try:
                    closing_data = session.get_closing_control_data()
                    default_cash = closing_data.get('default_cash_details') or {}
                    opening = default_cash.get('opening', 0.0)
                    cash_sales = default_cash.get('payment_amount', 0.0)
                    moves = default_cash.get('moves', [])
                    cash_moves = sum(m.get('amount', 0.0) for m in moves)
                    current_cash = default_cash.get('amount', opening + cash_sales + cash_moves)
                except Exception:
                    cash_pm = session.config_id._get_cash_payment_method()
                    opening = session.opening_balance or 0.0

                    orders = session._get_order_for_session_closing()
                    if cash_pm:
                        cash_payments = orders.payment_ids.filtered(lambda p: p.payment_method_id.id == cash_pm.id)
                    else:
                        cash_payments = orders.payment_ids.filtered(lambda p: p.payment_method_id.type == 'cash')

                    cash_sales = sum(cash_payments.mapped('amount'))
                    cash_moves = sum(session.bank_statement_line_ids.mapped('amount'))
                    current_cash = opening + cash_sales + cash_moves

                res['opening_balance'] = session.currency_id.round(opening)
                res['cash_sales'] = session.currency_id.round(cash_sales)
                res['cash_moves_total'] = session.currency_id.round(cash_moves)
                res['current_cash_balance'] = session.currency_id.round(current_cash)
                res['session_name'] = session.name

                if kwargs.get('force_x_report') or self.env.context.get('force_x_report'):
                    res['session_state'] = 'opened'
                    res['state'] = 'opened'

        return res


