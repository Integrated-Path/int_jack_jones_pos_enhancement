# -*- coding: utf-8 -*-
from datetime import timezone

from odoo import api, fields, models, _
from odoo.exceptions import ValidationError


class HrEmployee(models.Model):
    _inherit = 'hr.employee'

    pos_currency_id = fields.Many2one(
        'res.currency',
        string="POS Currency",
        related='company_id.currency_id',
        readonly=True,
    )
    pos_discount_percent = fields.Float(
        string="Employee Discount (%)",
        digits=(5, 2),
        default=0.0,
        help="Discount percentage applied when this employee purchases using an Employee Monthly Pricelist.",
    )
    pos_monthly_discount_limit = fields.Monetary(
        string="Monthly Discount Limit",
        currency_field='pos_currency_id',
        default=0.0,
        help="Maximum total discount amount allowed per calendar month (renews on the 1st of each month).",
    )
    pos_monthly_discount_used = fields.Monetary(
        string="Discount Used This Month",
        currency_field='pos_currency_id',
        compute='_compute_pos_monthly_discount_used',
    )
    pos_monthly_discount_remaining = fields.Monetary(
        string="Remaining Monthly Discount",
        currency_field='pos_currency_id',
        compute='_compute_pos_monthly_discount_used',
    )
    pos_discount_partner_id = fields.Many2one(
        'res.partner',
        string="POS Discount Partner",
        compute='_compute_pos_discount_partner_id',
        help="Partner record linked to this employee for POS employee discount matching.",
    )

    @api.constrains('pos_discount_percent', 'pos_monthly_discount_limit')
    def _check_pos_discount_values(self):
        for emp in self:
            if emp.pos_discount_percent < 0.0 or emp.pos_discount_percent > 100.0:
                raise ValidationError(_("Employee Discount (%) must be between 0 and 100."))
            if emp.pos_monthly_discount_limit < 0.0:
                raise ValidationError(_("Monthly Discount Limit cannot be negative."))

    @api.depends('work_contact_id', 'user_id', 'user_id.partner_id')
    def _compute_pos_discount_partner_id(self):
        for emp in self:
            emp.pos_discount_partner_id = emp.work_contact_id or emp.user_id.partner_id or False

    def _get_current_month_utc_bounds(self):
        """Return (month_start_utc, next_month_start_utc) as naive UTC datetimes."""
        now_utc = fields.Datetime.now()
        tz_now = fields.Datetime.context_timestamp(self, now_utc)
        month_start_tz = tz_now.replace(day=1, hour=0, minute=0, second=0, microsecond=0)
        if month_start_tz.month == 12:
            next_month_start_tz = month_start_tz.replace(year=month_start_tz.year + 1, month=1)
        else:
            next_month_start_tz = month_start_tz.replace(month=month_start_tz.month + 1)
        month_start_utc = month_start_tz.astimezone(timezone.utc).replace(tzinfo=None)
        next_month_start_utc = next_month_start_tz.astimezone(timezone.utc).replace(tzinfo=None)
        return month_start_utc, next_month_start_utc

    def _compute_pos_monthly_discount_used(self):
        if not self.ids:
            for emp in self:
                emp.pos_monthly_discount_used = 0.0
                emp.pos_monthly_discount_remaining = max(0.0, emp.pos_monthly_discount_limit or 0.0)
            return

        month_start_utc, next_month_start_utc = self._get_current_month_utc_bounds()
        grouped = self.env['pos.order'].sudo()._read_group(
            domain=[
                ('employee_discount_employee_id', 'in', self.ids),
                ('state', '!=', 'cancel'),
                ('date_order', '>=', month_start_utc),
                ('date_order', '<', next_month_start_utc),
            ],
            groupby=['employee_discount_employee_id'],
            aggregates=['employee_discount_amount:sum'],
        )
        used_by_emp = {emp.id: total for emp, total in grouped if emp}
        for emp in self:
            used = max(0.0, used_by_emp.get(emp.id, 0.0))
            emp.pos_monthly_discount_used = used
            emp.pos_monthly_discount_remaining = max(0.0, (emp.pos_monthly_discount_limit or 0.0) - used)

    @api.model
    def get_employee_discount_info(self, partner_id):
        """Return live employee discount config & remaining monthly quota for a partner."""
        if not partner_id:
            return False
        emp = self.sudo().search([
            ('active', '=', True),
            '|',
            ('work_contact_id', '=', partner_id),
            ('user_id.partner_id', '=', partner_id),
        ], limit=1)
        if not emp:
            return False
        return {
            'id': emp.id,
            'name': emp.name,
            'pos_discount_percent': emp.pos_discount_percent,
            'pos_monthly_discount_limit': emp.pos_monthly_discount_limit,
            'pos_monthly_discount_used': emp.pos_monthly_discount_used,
            'pos_monthly_discount_remaining': emp.pos_monthly_discount_remaining,
        }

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
        fields_list = super()._load_pos_data_fields(config)
        for f in [
            'id',
            'name',
            'user_id',
            'work_contact_id',
            'active',
            'pos_currency_id',
            'pos_discount_percent',
            'pos_monthly_discount_limit',
            'pos_monthly_discount_used',
            'pos_monthly_discount_remaining',
            'pos_discount_partner_id',
        ]:
            if f not in fields_list:
                fields_list.append(f)
        return fields_list
