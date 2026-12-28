"""Generates the sample Word files used by the automated tests (tests/fixtures).
Run: python scripts/make-docx-fixtures.py   (needs: pip install python-docx pillow)"""
import io, os
from docx import Document
from docx.oxml import OxmlElement
from docx.oxml.ns import qn
from docx.opc.constants import RELATIONSHIP_TYPE
from PIL import Image

OUT = os.path.join(os.path.dirname(__file__), '..', 'tests', 'fixtures')

def link(paragraph, text, url):
    h = OxmlElement('w:hyperlink')
    h.set(qn('r:id'), paragraph.part.relate_to(url, RELATIONSHIP_TYPE.HYPERLINK, is_external=True))
    run = paragraph.add_run(text)
    h.append(run._r)
    paragraph._p.append(h)

# 1. A talk: title, headings, bold, lists, a table, a picture and a link.
d = Document()
d.add_heading('Keeping Bees at Home', 0)
d.add_heading('Introduction (about 2 minutes)', 1)
p = d.add_paragraph('Hello and ')
p.add_run('welcome').bold = True
p.add_run('. I have kept bees for ')
p.add_run('ten').italic = True
p.add_run(' years, and I will never regret it.')
d.add_paragraph('There are two things to know:')
d.add_paragraph('Bees need water.', style='List Number')
d.add_paragraph('Bees need space.', style='List Number')
d.add_paragraph('And patience.', style='List Bullet')
d.add_heading('A quick story', 2)
d.add_paragraph('The first winter I lost every hive.')
png = io.BytesIO()
Image.new('RGB', (40, 30), 'orange').save(png, 'PNG')
png.seek(0)
d.add_picture(png)
d.add_heading('Costs & kit', 1)
t = d.add_table(rows=1, cols=2)
t.rows[0].cells[0].text, t.rows[0].cells[1].text = 'Item', 'Price'
for item, price in (('Hive', '£150'), ('Suit', '£60')):
    c = t.add_row().cells
    c[0].text, c[1].text = item, price
p = d.add_paragraph('See ')
link(p, 'the guide', 'https://example.com/guide')
p.add_run('. TBC: supplier. Use <b>plain</b> words.')
d.add_heading('Wrap-up', 1)
d.add_paragraph('Thank you.')
d.save(os.path.join(OUT, 'talk.docx'))

# 2. A plan with "Say:" lines and a Do / Say table.
d = Document()
d.add_heading('Part 1. Sign in', 1)
d.add_paragraph('Click Sign in.')
p = d.add_paragraph()
p.add_run('Say').bold = True
p.add_run(': “Everything you see today runs on this laptop.”')
p = d.add_paragraph()
p.add_run('Watch out for:').bold = True
p.add_run(' the slow first load.')
t = d.add_table(rows=2, cols=3)
for cell, text in zip(t.rows[0].cells, ('Do', 'You should see', 'Say')):
    cell.text = text
for cell, text in zip(t.rows[1].cells, ('Open the board', 'Three columns', '“This is our week.”')):
    cell.text = text
d.add_heading('Checklist', 1)
d.add_paragraph('Charger', style='List Bullet')
d.save(os.path.join(OUT, 'labelled.docx'))
