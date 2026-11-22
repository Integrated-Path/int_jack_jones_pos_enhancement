# -*- coding: utf-8 -*-
from odoo import api, fields, models, _
from odoo.exceptions import ValidationError


class ProductPricelist(models.Model):
    _inherit = 'product.pricelist'

    is_employee_pricelist = fields.Boolean(
        string="Employee Monthly Pricelist",
        default=False,
        help="When enabled, applies the assigned employee's discount percentage "
             "up to their monthly discount limit (automatically renewed each calendar month).",
    )
    employee_rule_ids = fields.One2many(
        'product.pricelist.employee.rule',
        'pricelist_id',
        string="Employee Discount Rules",
        help="Assign employees who receive this pricelist rule, their discount percentage, "
             "and their monthly maximum discount amount.",
    )

    @api.model
    def _load_pos_data_domain(self, data):
        domain = super()._load_pos_data_domain(data)
        emp_pricelists = self.search([('is_employee_pricelist', '=', True)])
        if emp_pricelists:
            return ['|', ('id', 'in', emp_pricelists.ids)] + domain
        return domain

    @api.model
    def _load_pos_data_fields(self, config):
        fields_list = super()._load_pos_data_fields(config)
        if 'is_employee_pricelist' not in fields_list:
            fields_list.append('is_employee_pricelist')
        return fields_list


class ProductPricelistEmployeeRule(models.Model):
    _name = 'product.pricelist.employee.rule'
    _inherit = ['pos.load.mixin']
    _description = 'Pricelist Employee Monthly Discount Rule'
    _order = 'employee_id, id'

    pricelist_id = fields.Many2one(
        'product.pricelist',
        string="Pricelist",
        required=True,
        ondelete='cascade',
    )
    employee_id = fields.Many2one(
        'hr.employee',
        string="Employee",
        required=True,
        ondelete='cascade',
    )
    currency_id = fields.Many2one(
        'res.currency',
        related='pricelist_id.currency_id',
        readonly=True,
    )
    discount_percent = fields.Float(
        string="Discount (%)",
        digits=(5, 2),
        required=True,
        default=0.0,
        help="Discount percentage applied for this employee under this pricelist.",
    )
    monthly_discount_limit = fields.Monetary(
        string="Monthly Max Discount",
        currency_field='currency_id',
        required=True,
        default=0.0,
        help="Maximum total discount amount this employee can receive per calendar month under this pricelist.",
    )
    monthly_discount_used = fields.Monetary(
        string="Used This Month",
        currency_field='currency_id',
        compute='_compute_monthly_usage',
    )
    monthly_discount_remaining = fields.Monetary(
        string="Remaining This Month",
        currency_field='currency_id',
        compute='_compute_monthly_usage',
    )

    _unique_pricelist_employee = models.Constraint(
        'UNIQUE(pricelist_id, employee_id)',
        'Each employee can only have one rule per pricelist.',
    )

    @api.constrains('discount_percent', 'monthly_discount_limit')
    def _check_rule_values(self):
        for rule in self:
            if rule.discount_percent < 0.0 or rule.discount_percent > 100.0:
                raise ValidationError(_("Discount (%) must be between 0 and 100."))
            if rule.monthly_discount_limit < 0.0:
                raise ValidationError(_("Monthly Max Discount cannot be negative."))

    def _compute_monthly_usage(self):
        if not self.ids:
            for rule in self:
                rule.monthly_discount_used = 0.0
                rule.monthly_discount_remaining = max(0.0, rule.monthly_discount_limit or 0.0)
            return

        month_start_utc, next_month_start_utc = self.env['hr.employee']._get_current_month_utc_bounds()
        emp_ids = self.mapped('employee_id').ids
        pricelist_ids = self.mapped('pricelist_id').ids
        grouped = self.env['pos.order'].sudo()._read_group(
            domain=[
                ('employee_discount_employee_id', 'in', emp_ids),
                ('pricelist_id', 'in', pricelist_ids),
                ('state', '!=', 'cancel'),
                ('date_order', '>=', month_start_utc),
                ('date_order', '<', next_month_start_utc),
            ],
            groupby=['pricelist_id', 'employee_discount_employee_id'],
            aggregates=['employee_discount_amount:sum'],
        )
        used_map = {
            (pl.id, emp.id): total
            for pl, emp, total in grouped
            if pl and emp
        }
        for rule in self:
            used = max(0.0, used_map.get((rule.pricelist_id.id, rule.employee_id.id), 0.0))
            rule.monthly_discount_used = used
            rule.monthly_discount_remaining = max(0.0, (rule.monthly_discount_limit or 0.0) - used)

    @api.model
    def _load_pos_data_domain(self, data):
        pricelist_data = data.get('product.pricelist')
        pricelist_ids = pricelist_data.ids if hasattr(pricelist_data, 'ids') else []
        if pricelist_ids:
            return [('pricelist_id', 'in', pricelist_ids)]
        return [('pricelist_id.is_employee_pricelist', '=', True)]

    @api.model
    def _load_pos_data_fields(self, config):
        return [
            'id',
            'pricelist_id',
            'employee_id',
            'discount_percent',
            'monthly_discount_limit',
            'monthly_discount_used',
            'monthly_discount_remaining',
        ]
