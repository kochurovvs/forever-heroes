"""Add the prototype-only navigation to a packaged dashboard."""
import argparse
from pathlib import Path

root = Path(__file__).resolve().parent
parser = argparse.ArgumentParser()
parser.add_argument('input', type=Path)
parser.add_argument('output', type=Path)
args = parser.parse_args()
page = args.input.read_text()
if 'id="reagent-preview"' in page:
    raise SystemExit('Preview navigation already present')
page = page.replace('Side Quest Company · Heroes &amp; Dungeons</title>',
                    'Side Quest Company · Помощь команде · Макет 2</title>', 1)
page = page.replace('</header>', '</header>' + (root / 'preview-header.html').read_text(), 1)
# The production generator omits optional body/html end tags. A complete body
# also gives the preview server a safe live-reload insertion point: otherwise
# its fallback can inject into a </svg> string inside the inline renderer.
page = page.replace('<main>', '<body><main>', 1)
page += '\n<script>' + (root / 'preview.js').read_text().replace('</script', '<\\/script') + '</script>\n'
page += '</body></html>\n'
args.output.parent.mkdir(parents=True, exist_ok=True)
args.output.write_text(page)
print(args.output)
