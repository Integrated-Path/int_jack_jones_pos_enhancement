# -*- coding: utf-8 -*-
from odoo import models, api


class PosSession(models.Model):
    _inherit = 'pos.session'

    @api.model
    def _load_pos_data_models(self, config):
        data = super()._load_pos_data_models(config)
        for model_name in ('hr.employee', 'product.pricelist.employee.rule'):
            if model_name not in data:
                data.append(model_name)
        return data

    def action_print_x_report(self):
        """Print Z / X Report in 80mm thermal receipt format."""
        self.ensure_one()
        return self.env.ref('int_jack_jones_pos_enhancement.action_report_pos_session_thermal').report_action(self)

