# -*- coding: utf-8 -*-
from odoo import api, fields, models
from odoo.tools import SQL


class ReportPosOrder(models.Model):
    _inherit = 'report.pos.order'

    salesperson_id = fields.Many2one('hr.employee', string='Salesperson', readonly=True)
    product_default_code = fields.Char(string='Reference', readonly=True)
    product_name = fields.Char(string='Product Name', readonly=True)
    product_size = fields.Char(string='Size', readonly=True)
    product_color = fields.Char(string='Colour', readonly=True)
    product_attribute_values = fields.Char(string='Attribute Values', readonly=True)

    def _select(self):
        return SQL(
            """%s,
                s.salesperson_id AS salesperson_id,
                p.default_code AS product_default_code,
                COALESCE(pt.name->>'en_US', (SELECT value FROM jsonb_each_text(pt.name) LIMIT 1)) AS product_name,
                pa_agg.product_size AS product_size,
                pa_agg.product_color AS product_color,
                pa_agg.product_attribute_values AS product_attribute_values
            """,
            super()._select(),
        )

    def _from(self):
        return SQL(
            """%s
                LEFT JOIN (
                    SELECT
                        pvc.product_product_id AS product_id,
                        STRING_AGG(
                            COALESCE(pav.name->>'en_US', (SELECT value FROM jsonb_each_text(pav.name) LIMIT 1)),
                            ', ' ORDER BY pa.sequence, pa.id, pav.sequence, pav.id
                        ) AS product_attribute_values,
                        CASE
                            WHEN MAX(CASE WHEN LOWER(COALESCE(pa.name->>'en_US', '')) = 'length' THEN COALESCE(pav.name->>'en_US', (SELECT value FROM jsonb_each_text(pav.name) LIMIT 1)) END) IS NOT NULL
                                 AND MAX(CASE WHEN LOWER(COALESCE(pa.name->>'en_US', '')) = 'size' THEN COALESCE(pav.name->>'en_US', (SELECT value FROM jsonb_each_text(pav.name) LIMIT 1)) END) IS NOT NULL
                            THEN CONCAT(
                                MAX(CASE WHEN LOWER(COALESCE(pa.name->>'en_US', '')) = 'size' THEN COALESCE(pav.name->>'en_US', (SELECT value FROM jsonb_each_text(pav.name) LIMIT 1)) END),
                                ' / L',
                                REPLACE(MAX(CASE WHEN LOWER(COALESCE(pa.name->>'en_US', '')) = 'length' THEN COALESCE(pav.name->>'en_US', (SELECT value FROM jsonb_each_text(pav.name) LIMIT 1)) END), '"', '')
                            )
                            ELSE COALESCE(
                                MAX(CASE WHEN LOWER(COALESCE(pa.name->>'en_US', '')) = 'size' THEN COALESCE(pav.name->>'en_US', (SELECT value FROM jsonb_each_text(pav.name) LIMIT 1)) END),
                                MAX(CASE WHEN LOWER(COALESCE(pa.name->>'en_US', '')) = 'length' THEN COALESCE(pav.name->>'en_US', (SELECT value FROM jsonb_each_text(pav.name) LIMIT 1)) END)
                            )
                        END AS product_size,
                        MAX(CASE WHEN LOWER(COALESCE(pa.name->>'en_US', '')) IN ('colour', 'color') THEN COALESCE(pav.name->>'en_US', (SELECT value FROM jsonb_each_text(pav.name) LIMIT 1)) END) AS product_color
                    FROM product_variant_combination pvc
                    JOIN product_template_attribute_value ptav ON ptav.id = pvc.product_template_attribute_value_id
                    JOIN product_attribute_value pav ON pav.id = ptav.product_attribute_value_id
                    JOIN product_attribute pa ON pa.id = pav.attribute_id
                    GROUP BY pvc.product_product_id
                ) pa_agg ON pa_agg.product_id = p.id
            """,
            super()._from(),
        )

    def _group_by(self):
        return SQL(
            """%s,
                s.salesperson_id,
                p.default_code,
                pt.name,
                pa_agg.product_size,
                pa_agg.product_color,
                pa_agg.product_attribute_values
            """,
            super()._group_by(),
        )

    @api.model
    def get_product_pivot_columns(self, product_ids):
        """Return {str(product_id): {reference, name, size, color}} for decoupled Pivot display."""
        if not product_ids:
            return {}
        products = self.env['product.product'].with_context(active_test=False).browse(
            [int(pid) for pid in product_ids if pid]
        )
        result = {}
        for prod in products:
            if not prod.exists():
                continue
            size_val = ''
            length_val = ''
            color_val = ''
            other_vals = []
            for ptav in prod.product_template_attribute_value_ids:
                attr_name = (ptav.attribute_id.name or '').strip().lower()
                val_name = (ptav.name or '').strip()
                if attr_name == 'size':
                    size_val = val_name
                elif attr_name == 'length':
                    length_val = val_name.replace('"', '')
                elif attr_name in ('colour', 'color'):
                    color_val = val_name
                elif val_name:
                    other_vals.append(val_name)

            if size_val and length_val:
                size_display = f"{size_val} / L{length_val}"
            else:
                size_display = size_val or length_val

            if not size_display and other_vals:
                size_display = other_vals.pop(0)
            if not color_val and other_vals:
                color_val = ', '.join(other_vals)

            result[str(prod.id)] = {
                'reference': prod.default_code or '',
                'name': prod.product_tmpl_id.name or prod.name or '',
                'size': size_display,
                'color': color_val,
            }
        return result
