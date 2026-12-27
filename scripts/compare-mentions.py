"""Compare two card-text snapshots after expanding traditional-character matching."""
import csv
import json
from collections import Counter
from pathlib import Path
import argparse


def compare(before, after, output):
    def data(folder):
        with (folder / 'card-text.jsonl').open(encoding='utf8') as f:
            for line in f:
                yield json.loads(line)

    changed, count = [], 0
    for old, new in zip(data(before), data(after), strict=True):
        count += 1
        source, current = old.pop('references'), new.pop('references')
        if old != new:
            raise ValueError('原文或其他数据发生变化 ' + old['id'])
        for a, b in zip(source, current, strict=True):
            if a == b:
                continue
            keys = set(a) | set(b)
            if any(a[k] != b[k] for k in keys - {'targets', 'risks', 'sameNumber'}):
                raise ValueError('引用边界、主体或原文改变 ' + old['id'])
            targets = set(a['targets']) | ({old['id']} if a['sameNumber'] else set())
            updated = set(b['targets']) | ({new['id']} if b['sameNumber'] else set())
            if not targets < updated or set(b['risks']) != set(a['risks']) - {'unmatched'}:
                raise ValueError('原匹配丢失或风险标记异常 ' + old['id'])
            text = new['detail'][b['section']]
            start, end = b['start'], b['end']
            if b['label'] != text[start:end]:
                raise ValueError('原文切片异常 ' + old['id'])
            method = '繁简与异体字对照'
            if b['mode'] == 'trait':
                method = {'無垢的巨人': '作品内特征译名对照「無垢の巨人」',
                          '重新想像': '作品内特征译名对照「リ・イマジネーション」'}.get(b['label'], method)
            changed.append([new['id'], new['name'], '正文' if b['section'] == 'effect' else '触发',
                            start, end, b['label'], b['mode'], method, len(targets), len(updated),
                            ' '.join(sorted(updated - targets)), ' '.join(b['risks']), new['detail']['url']])
    with output.open('w', encoding='utf-8-sig', newline='') as f:
        writer = csv.writer(f)
        writer.writerow(['卡号','卡名','区域','起点','终点不含','原文','类型','本地匹配依据','原匹配数','新匹配数','新增卡号含同号','保留语境标记','来源'])
        for row in changed:
            writer.writerow(["'"+s if isinstance(s,str) and s.startswith(('=', '+', '-', '@')) else s for s in row])
    print(f'对照 {count} 种主卡，原始正文、触发及其他字段不变。'
          f'{len(Counter(r[0] for r in changed))} 种卡的 {len(changed)} 处引用新增 '
          f'{sum(r[9]-r[8] for r in changed)} 个对应卡号，按引用分别计数。')


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    for field in ['before', 'after', 'output']:
        parser.add_argument(field, type=Path)
    args = parser.parse_args()
    compare(args.before, args.after, args.output)
