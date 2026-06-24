from pptx import Presentation
from pptx.util import Pt
import os

path = "/Users/AG125765/Library/CloudStorage/OneDrive-ZensarTechnologiesLtd/Zensar Docs/Proposals/2026/NFUM/ZenseAI.QI NFUM - Demo V2.0.pptx"
prs = Presentation(path)

print(f"Slides: {len(prs.slides)}")
print(f"Width: {prs.slide_width.inches:.2f}  Height: {prs.slide_height.inches:.2f}")

for idx, slide in enumerate(prs.slides):
    print(f"\n=== Slide {idx+1} ===")
    for shape in slide.shapes:
        x = round(shape.left/914400, 3)
        y = round(shape.top/914400, 3)
        w = round(shape.width/914400, 3)
        h = round(shape.height/914400, 3)
        print(f"  shape='{shape.name}'  type={shape.shape_type}  pos=({x},{y})  size=({w}x{h})")
        try:
            fill = shape.fill
            if fill.type == 1:
                print(f"    fill=#{fill.fore_color.rgb}")
        except Exception:
            pass
        if shape.has_text_frame:
            for para in shape.text_frame.paragraphs:
                for run in para.runs:
                    t = run.text.strip()
                    if not t:
                        continue
                    sz = run.font.size.pt if run.font.size else None
                    bold = run.font.bold
                    col = ''
                    try:
                        if run.font.color.type:
                            col = str(run.font.color.rgb)
                    except Exception:
                        pass
                    fn = run.font.name
                    print(f"    text='{t[:100]}'  size={sz}  bold={bold}  color={col}  font={fn}")
