# -*- coding: utf-8 -*-
from odoo import models, api


class PosSession(models.Model):
    _inherit = 'pos.session'

    @api.model
    def _load_pos_data_models(self, config):
        data = super()._load_pos_data_models(config)
        if 'hr.employee' not in data:
            data.append('hr.employee')
        return data

    def action_print_x_report(self):
        """Print X Report (Mid-Day / Cashier shift report with current drawer balance)."""
        self.ensure_one()
        return self.env.ref('point_of_sale.sale_details_report').with_context(force_x_report=True).report_action(
            [],
            data={
                'date_start': False,
                'date_stop': False,
                'config_ids': self.config_id.ids,
                'session_ids': self.ids,
                'force_x_report': True,
            }
        )

