# -*- coding: utf-8 -*-
{
    'name': 'Jack & Jones - POS Enhancements',
    'version': '20.0.1.0.4',
    'category': 'Point of Sale',
    'summary': 'Change Cashier with X Report & Salesperson selection on POS for Jack & Jones',
    'description': """
Jack & Jones POS Enhancements (Odoo 20)
=======================================
1. Change Cashier button next to Close Register:
   - Prints mid-day X Report (including current cash balance and transaction details).
   - Syncs orders and redirects to backend session view.
2. X Report on Session View:
   - Adds a 'Print X Report' button to the backend pos.session form view anytime.
3. Salesperson Selection:
   - Adds a dedicated Salesperson button next to the Customer button in the POS view.
   - Allows selecting an employee as the salesperson for the order.
   - Tracks salesperson on pos.order in backend and on customer receipts.
    """,
    'author': 'Integrated Path',
    'website': 'https://www.integratedpath.net',
    'license': 'LGPL-3',
    'depends': [
        'point_of_sale',
        'pos_hr',
        'hr',
        'stock',
        'int_jack_jones_pos_print',
    ],
    'data': [
        'security/ir.access.csv',
        'views/pos_config_views.xml',
        'views/pos_order_views.xml',
        'views/pos_session_views.xml',
        'views/product_pricelist_views.xml',
        'views/hr_employee_views.xml',
        'views/report_pos_order_views.xml',
        'views/pos_session_sales_details_templates.xml',
        'views/pos_order_receipt_templates.xml',
        'views/pos_session_thermal_report.xml',
        'wizard/pos_order_change_payment_wizard_views.xml',
        'views/product_stock_report_views.xml',
    ],
    'assets': {
        'web.assets_backend_lazy': [
            'int_jack_jones_pos_enhancement/static/src/js/pos_order_report_pivot.js',
            'int_jack_jones_pos_enhancement/static/src/xml/pos_order_report_pivot.xml',
        ],
        'point_of_sale._assets_pos': [
            'int_jack_jones_pos_enhancement/static/src/js/pos_order.js',
            'int_jack_jones_pos_enhancement/static/src/js/pos_order_line.js',
            'int_jack_jones_pos_enhancement/static/src/js/pos_store.js',
            'int_jack_jones_pos_enhancement/static/src/js/pos_ticket_printer.js',
            'int_jack_jones_pos_enhancement/static/src/js/burger_menu_dialog.js',
            'int_jack_jones_pos_enhancement/static/src/js/closing_popup.js',
            'int_jack_jones_pos_enhancement/static/src/js/control_buttons.js',
            'int_jack_jones_pos_enhancement/static/src/js/price_checker_popup.js',
            'int_jack_jones_pos_enhancement/static/src/js/login_screen.js',
            'int_jack_jones_pos_enhancement/static/src/js/payment_selection_popup.js',
            'int_jack_jones_pos_enhancement/static/src/js/payment_screen.js',
            'int_jack_jones_pos_enhancement/static/src/js/order_details_dialog.js',
            'int_jack_jones_pos_enhancement/static/src/js/ticket_screen.js',
            'int_jack_jones_pos_enhancement/static/src/xml/control_buttons.xml',
            'int_jack_jones_pos_enhancement/static/src/xml/burger_menu_dialog.xml',
            'int_jack_jones_pos_enhancement/static/src/xml/closing_popup.xml',
            'int_jack_jones_pos_enhancement/static/src/xml/order_display.xml',
            'int_jack_jones_pos_enhancement/static/src/xml/price_checker_popup.xml',
            'int_jack_jones_pos_enhancement/static/src/xml/login_screen.xml',
            'int_jack_jones_pos_enhancement/static/src/xml/payment_selection_popup.xml',
            'int_jack_jones_pos_enhancement/static/src/xml/payment_screen.xml',
            'int_jack_jones_pos_enhancement/static/src/xml/order_details_dialog.xml',
            'int_jack_jones_pos_enhancement/static/src/xml/ticket_screen.xml',
        ],
    },
    'installable': True,
    'application': False,
    'auto_install': False,
}
