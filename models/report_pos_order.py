# -*- coding: utf-8 -*-
from odoo import fields, models
from odoo.tools import SQL


class ReportPosOrder(models.Model):
    _inherit = 'report.pos.order'

    salesperson_id = fields.Many2one('hr.employee', string='Salesperson', readonly=True)

    def _select(self):
        return SQL('%s, s.salesperson_id AS salesperson_id', super()._select())

    def _group_by(self):
        return SQL('%s, s.salesperson_id', super()._group_by())
