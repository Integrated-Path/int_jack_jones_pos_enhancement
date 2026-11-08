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

    @api.model
    def _load_pos_data_fields(self, config):
        fields_list = super()._load_pos_data_fields(config)
        if 'salesperson_id' not in fields_list:
            fields_list.append('salesperson_id')
        return fields_list

    def _process_order(self, order, existing_order):
        salesperson_id = order.get('salesperson_id')
        if isinstance(salesperson_id, dict):
            order['salesperson_id'] = salesperson_id.get('id', False)
        elif isinstance(salesperson_id, list):
            order['salesperson_id'] = salesperson_id[0] if salesperson_id else False

        order_id = super()._process_order(order, existing_order)
        if existing_order and 'salesperson_id' in order:
            existing_order.write({'salesperson_id': order.get('salesperson_id')})
        return order_id

