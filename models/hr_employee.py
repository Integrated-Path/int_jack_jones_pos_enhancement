# -*- coding: utf-8 -*-
from odoo import models, api


class HrEmployee(models.Model):
    _inherit = 'hr.employee'

    @api.model
    def _load_pos_data_domain(self, data):
        # Allow all active employees in the company to be available for salesperson selection
        config = data.get('pos.config')
        company_id = False
        if config:
            if hasattr(config, 'company_id'):
                company_id = config.company_id.id
            elif isinstance(config, dict):
                company_id = config.get('company_id')
                if isinstance(company_id, (list, tuple)):
                    company_id = company_id[0]

        if company_id:
            return [('company_id', '=', company_id), ('active', '=', True)]
        return [('active', '=', True)]

    @api.model
    def _load_pos_data_fields(self, config):
        fields = super()._load_pos_data_fields(config)
        for f in ['id', 'name', 'user_id', 'work_contact_id', 'active']:
            if f not in fields:
                fields.append(f)
        return fields
