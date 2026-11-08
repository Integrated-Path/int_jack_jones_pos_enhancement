# -*- coding: utf-8 -*-
from odoo import models, fields, api


class PosOrder(models.Model):
    _inherit = 'pos.order'

    salesperson_id = fields.Many2one(
        'hr.employee',
        string="Salesperson",
        help="Employee who acted as the salesperson for this order.",
        tracking=True,
    )

    def _process_order(self, order, existing_order):
        salesperson = order.get('salesperson_id')
        if isinstance(salesperson, dict):
            order['salesperson_id'] = salesperson.get('id', False)
        elif isinstance(salesperson, (list, tuple)):
            order['salesperson_id'] = salesperson[0] if salesperson else False
        elif not salesperson:
            order['salesperson_id'] = False

        return super()._process_order(order, existing_order)
