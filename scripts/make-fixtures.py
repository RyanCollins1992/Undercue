"""Generates the sample PDFs used by the automated tests (tests/fixtures).
Run: python scripts/make-fixtures.py   (needs: pip install reportlab pillow)"""
import io, os
from reportlab.lib.pagesizes import A4
from reportlab.lib.styles import getSampleStyleSheet, ParagraphStyle
from reportlab.platypus import SimpleDocTemplate, Paragraph, Spacer, PageBreak, ListFlowable, ListItem, Image
from reportlab.pdfgen import canvas

OUT = os.path.join(os.path.dirname(__file__), '..', 'tests', 'fixtures')
os.makedirs(OUT, exist_ok=True)
ss = getSampleStyleSheet()
H = ParagraphStyle('H', parent=ss['Heading1'], fontSize=16, fontName='Helvetica-Bold')
B = ParagraphStyle('B', parent=ss['BodyText'], fontSize=10.5, leading=14)
SAMEB = ParagraphStyle('SB', parent=B, fontName='Helvetica-Bold', spaceBefore=14)

def bullets(items):
    return ListFlowable([ListItem(Paragraph(t, B)) for t in items], bulletType='bullet')

# 1. Three sections, prose style, no explicit "Say:" labels.
doc = SimpleDocTemplate(os.path.join(OUT, 'three-sections.pdf'), pagesize=A4)
doc.build([
    Paragraph('Acme Analytics Product Tour', ParagraphStyle('T', parent=H, fontSize=24)),
    Paragraph('Introduction', H),
    Paragraph('Welcome everyone. Today I will show how Acme Analytics turns raw sales data into a weekly report.', B),
    Paragraph('Remember to mention that all data in this demo is sample data.', B),
    Paragraph('Live dashboard', H),
    Paragraph('Open the Dashboard tab and select the Last 7 days filter.', B),
    Paragraph('The dashboard updates every five minutes from the connected sources.', B),
    bullets(['Revenue by region', 'Top ten products', 'Click Export to download a CSV']),
    Paragraph('Next, let\'s look at how reports are scheduled.', B),
    Paragraph('Wrap-up', H),
    Paragraph('Explain that scheduled reports are emailed every Monday at 9am.', B),
    Paragraph('Pricing for the enterprise tier is TBC.', B),
])

# 2. Seven numbered steps with same-size bold headings, an image and a figure reference.
buf = io.BytesIO()
from PIL import Image as PILImage
PILImage.new('RGB', (200, 100), (60, 120, 200)).save(buf, 'PNG'); buf.seek(0)
img_path = os.path.join(OUT, '_tmp.png'); open(img_path, 'wb').write(buf.getvalue())
story = [Paragraph('Onboarding walkthrough', ParagraphStyle('T2', parent=H, fontSize=20))]
for i in range(1, 8):
    story += [Spacer(1, 10), Paragraph(f'Step {i}: Screen {i}', SAMEB),
              Paragraph(f'Say: "On screen {i} the user completes part {i} of onboarding."', B),
              Paragraph(f'Click Continue to move to screen {i + 1}.', B)]
    if i == 3:
        story += [Image(img_path, width=200, height=100), Paragraph('See Figure 1 for the layout of screen 3.', B)]
    if i == 4:
        story.append(PageBreak())
SimpleDocTemplate(os.path.join(OUT, 'seven-steps.pdf'), pagesize=A4).build(story)
os.remove(img_path)

# 3. No headings at all, two pages of plain text.
c = canvas.Canvas(os.path.join(OUT, 'no-headings.pdf'), pagesize=A4)
for p in range(2):
    y = 780
    for i in range(12):
        c.setFont('Helvetica', 11)
        c.drawString(60, y, f'Plain line {i + 1} on page {p + 1} describing the product in ordinary sentences.')
        y -= 16
    c.showPage()
c.save()

# 4. "Scanned": the page is only an image of text (no text layer).
im = PILImage.new('RGB', (1240, 600), 'white')
from PIL import ImageDraw, ImageFont
d = ImageDraw.Draw(im)
try:
    f = ImageFont.truetype('/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf', 40)
except Exception:
    f = ImageFont.load_default()
d.text((60, 60), 'Scanned Demo Plan', fill='black', font=f)
d.text((60, 160), 'Open the settings page and show the theme toggle.', fill='black', font=f)
p = os.path.join(OUT, '_scan.png'); im.save(p)
c = canvas.Canvas(os.path.join(OUT, 'scanned.pdf'), pagesize=A4)
c.drawImage(p, 30, 500, width=535, height=260); c.showPage(); c.save()
os.remove(p)
print('fixtures written to', os.path.abspath(OUT))
