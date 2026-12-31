# -*- coding: utf-8 -*-
import io
import json
from collections import deque

from werkzeug.datastructures import FileStorage
from werkzeug.exceptions import UnprocessableEntity

from odoo import _, http
from odoo.addons.web.controllers.pivot import TableExporter
from odoo.http import request
from odoo.http.stream import content_disposition
from odoo.tools import osutil


class PosOrderReportTableExporter(TableExporter):

    @http.route('/web/pivot/export_xlsx', type='http', auth="user", readonly=True)
    def export_xlsx(self, data, **kw):
        raw_bytes = data.read() if isinstance(data, FileStorage) else data
        jdata = json.loads(raw_bytes) if isinstance(raw_bytes, (bytes, str)) else raw_bytes
        if not jdata:
            raise UnprocessableEntity(_('No data to export'))

        decoupled_cols = jdata.get('decoupled_product_columns')
        if not decoupled_cols or not isinstance(decoupled_cols, list):
            return super().export_xlsx(
                raw_bytes if isinstance(raw_bytes, (bytes, str)) else json.dumps(jdata),
                **kw,
            )

        import xlsxwriter  # noqa: PLC0415

        col_offset = len(decoupled_cols)
        output = io.BytesIO()
        workbook = xlsxwriter.Workbook(output, {'in_memory': True})
        worksheet = workbook.add_worksheet(jdata['title'])

        header_bold = workbook.add_format({'bold': True, 'pattern': 1, 'bg_color': '#AAAAAA'})
        header_plain = workbook.add_format({'pattern': 1, 'bg_color': '#AAAAAA'})
        bold = workbook.add_format({'bold': True})

        measure_count = min(jdata['measure_count'], 100000)

        # Step 1: writing col group headers
        col_group_headers = jdata['col_group_headers']
        x, y, carry = col_offset, 0, deque()
        for i, header_row in enumerate(col_group_headers):
            for c_idx in range(col_offset):
                worksheet.write(i, c_idx, '', header_plain)
            for header in header_row:
                while carry and carry[0]['x'] == x:
                    cell = carry.popleft()
                    for j in range(measure_count):
                        worksheet.write(y, x + j, '', header_plain)
                    if cell['height'] > 1:
                        carry.append({'x': x, 'height': cell['height'] - 1})
                    x = x + measure_count
                width = min(header['width'], 100000)
                for j in range(width):
                    worksheet.write(y, x + j, header['title'] if j == 0 else '', header_plain)
                if header['height'] > 1:
                    carry.append({'x': x, 'height': header['height'] - 1})
                x = x + width
            while carry and carry[0]['x'] == x:
                cell = carry.popleft()
                for j in range(measure_count):
                    worksheet.write(y, x + j, '', header_plain)
                if cell['height'] > 1:
                    carry.append({'x': x, 'height': cell['height'] - 1})
                x = x + measure_count
            x, y = col_offset, y + 1

        # Step 2: writing measure headers + decoupled product column headers
        measure_headers = jdata['measure_headers']
        if measure_headers:
            for c_idx, col_title in enumerate(decoupled_cols):
                worksheet.write(y, c_idx, col_title, header_bold)
            for measure in measure_headers:
                style = header_bold if measure['is_bold'] else header_plain
                worksheet.write(y, x, measure['title'], style)
                x = x + 1
            x, y = col_offset, y + 1
            worksheet.set_column(0, 0, 14)
            worksheet.set_column(1, 1, 34)
            worksheet.set_column(2, 3, 16)
            worksheet.set_column(col_offset, col_offset + len(measure_headers), 16)

        # Step 3: writing data rows
        for row in jdata['rows']:
            product_cols = row.get('product_cols')
            if product_cols and len(product_cols) == col_offset:
                for c_idx, val in enumerate(product_cols):
                    prefix = f"{row['indent'] * '     '}" if c_idx == 0 else ""
                    worksheet.write(y, c_idx, f"{prefix}{val}", header_plain)
            else:
                worksheet.write(y, 0, f"{row['indent'] * '     '}{row['title']}", header_plain)
                for c_idx in range(1, col_offset):
                    worksheet.write(y, c_idx, '', header_plain)

            x = col_offset
            for cell in row['values']:
                if cell.get('is_bold', False):
                    worksheet.write(y, x, cell['value'], bold)
                else:
                    worksheet.write(y, x, cell['value'])
                x = x + 1
            y = y + 1

        workbook.close()
        xlsx_data = output.getvalue()
        filename = osutil.clean_filename(
            _("Pivot %(title)s (%(model_name)s)", title=jdata['title'], model_name=jdata['model'])
        )
        return request.make_response(
            xlsx_data,
            headers=[
                ('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'),
                ('Content-Disposition', content_disposition(filename + '.xlsx')),
            ],
        )
