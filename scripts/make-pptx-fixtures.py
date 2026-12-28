"""Generates the sample PowerPoint file used by the automated tests (tests/fixtures).
Run: python scripts/make-pptx-fixtures.py   (needs: pip install python-pptx pillow)"""
import io, os
from PIL import Image
from pptx import Presentation
from pptx.util import Inches

OUT = os.path.join(os.path.dirname(__file__), '..', 'tests', 'fixtures')

p = Presentation()
title, bullets, title_only = p.slide_layouts[0], p.slide_layouts[1], p.slide_layouts[5]

s = p.slides.add_slide(title)
s.shapes.title.text = 'Keeping Bees at Home'
s.placeholders[1].text = 'A talk for beginners'
s.notes_slide.notes_text_frame.text = 'Hello and welcome.\nI have kept bees for ten years.'

s = p.slides.add_slide(bullets)
s.shapes.title.text = 'What bees need'
body = s.placeholders[1].text_frame
body.text = 'Water'
second = body.add_paragraph()
second.text = 'Space & a quiet corner'
second.level = 1
notes = s.notes_slide.notes_text_frame
notes.text = 'Open your hearts to them. '
run = notes.paragraphs[0].add_run()
run.text = 'Never rush.'
run.font.bold = True

s = p.slides.add_slide(title_only)
s.shapes.title.text = 'Costs'
table = s.shapes.add_table(3, 2, Inches(1), Inches(2), Inches(6), Inches(2)).table
for r, row in enumerate([('Item', 'Price'), ('Hive', '£150'), ('Suit', '£60')]):
    for c, text in enumerate(row):
        table.cell(r, c).text = text
png = io.BytesIO()
Image.new('RGB', (40, 40), 'orange').save(png, 'PNG')
png.seek(0)
s.shapes.add_picture(png, Inches(8), Inches(5))

s = p.slides.add_slide(title_only)
s.shapes.title.text = 'Spare slide'
s.notes_slide.notes_text_frame.text = 'Only if there is time.'
s._element.set('show', '0')

# The last slide made is shown second, so its file name doesn't give its place.
s = p.slides.add_slide(title_only)
s.shapes.title.text = 'Why bees?'
s.notes_slide.notes_text_frame.text = 'They feed us all.'
ids = p.slides._sldIdLst
ids.insert(1, ids[-1])

p.save(os.path.join(OUT, 'slides.pptx'))
