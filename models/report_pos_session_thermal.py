# -*- coding: utf-8 -*-
from odoo import models, api


class ReportPosSessionThermal(models.AbstractModel):
    _name = 'report.int_jack_jones_pos_enhancement.report_pos_thermal'
    _description = 'POS Session Thermal Z / X Report'

    @api.model
    def _get_report_values(self, docids, data=None):
        sessions = self.env['pos.session'].browse(docids)
        sale_details_model = self.env['report.point_of_sale.report_saledetails']
        reports_data = []

        for session in sessions:
            details = sale_details_model.get_sale_details(session_ids=session.ids)
            currency = session.currency_id

            def format_amt(amount):
                if currency.position == 'after':
                    return f"{amount:,.2f} {currency.symbol}"
                return f"{currency.symbol} {amount:,.2f}"

            reports_data.append({
                'session': session,
                'details': details,
                'currency': currency,
                'format_amt': format_amt,
                'report_title': 'Z REPORT' if session.state == 'closed' else 'X REPORT',
            })

        return {
            'doc_ids': docids,
            'doc_model': 'pos.session',
            'docs': sessions,
            'reports_data': reports_data,
        }
