"""All visible actions run on the local studio, with no external network."""
from pathlib import Path
from playwright.sync_api import sync_playwright, expect
import json, os, tempfile, re
ROOT=Path(__file__).resolve().parent.parent
OUT=Path(os.environ.get('STUDIO_SHOTS',tempfile.gettempdir()))
ORIGIN='http://127.0.0.1:3000/'
def run(browser,width,height):
    ctx=browser.new_context(viewport={'width':width,'height':height},locale='zh-CN',has_touch=width<800,accept_downloads=True)
    errors=[];sent=[]
    def route(r):
        req=r.request
        if req.url==ORIGIN:
            r.fulfill(path=str(ROOT/'dist/lab.html'),content_type='text/html; charset=utf-8')
        elif req.url=='https://api.example.test/v1/chat/completions':
            headers={'access-control-allow-origin':'*','access-control-allow-headers':'Content-Type, Authorization','access-control-allow-methods':'POST, OPTIONS'}
            if req.method=='POST':
                assert req.headers.get('authorization')=='Bearer test-only-fixture'
                sent.append(req.post_data_json)
            r.fulfill(json={'choices':[{'message':{'content':'模拟建议 / 该回答仅用于本地验证'}}]},headers=headers)
        else:r.abort()
    ctx.route('**/*',route)
    t=ctx.new_page()
    t.on('pageerror',lambda err:errors.append(str(err)))
    t.set_default_timeout(14000)
    t.goto(ORIGIN,wait_until='domcontentloaded',timeout=60000)
    loc=t.locator
    def click(name):t.get_by_role('button',name=name,exact=True).first.click()
    def nav(name):loc('.main-nav').get_by_role('button',name=name,exact=True).click()
    def shot(k,anchor=None):
        if anchor:loc(anchor).first.evaluate("node=>{window.scrollBy(0,node.getBoundingClientRect().top-112)}")
        t.wait_for_timeout(130)
        assert not errors,errors
        assert t.evaluate('document.documentElement.scrollWidth')<=width+1,(k,width)
        t.screenshot(path=OUT/f'studio-{k}-{width}.jpg',quality=90)
        print(width,k,'ok',flush=True)
    try:
        expect(loc('.tune-title')).to_contain_text('50 / 50',timeout=40000)
        shot('lab')
        loc('.tune-card').filter(has_text='ARK-1-048').click()
        mark=loc('.pf-text').first
        mark.locator('summary').click()
        mark.locator('button').first.click()
        expect(mark.locator('mark')).to_be_visible()
        click('用此组合替换 A、B 组并精算')
        expect(loc('.tune-advanced')).to_contain_text('B × 12')
        shot('raid','.tune-math')
        t.get_by_label('选择组牌作品').select_option('JJK')
        loc('.tune-card').first.click()
        expect(loc('.tune-info')).to_contain_text('核对官网原文')
        shot('evidence','.tune-tools')
        expect(loc('.copy-comparison button').first).to_contain_text('14.00%')
        click('按 2 张调整此卡')
        click('询问大模型 · 此卡放几张合适？')
        expect(t.get_by_label('组牌问题')).to_have_value(re.compile('.*当前 2 张.*14.00%.*'))
        click('还原')
        t.get_by_label('选择组牌作品').select_option('ARK')
        loc('.tune-advanced summary').click()
        click('清空两组')
        loc('.tune-assign').nth(0).locator('button').first.click()
        loc('.tune-assign').nth(1).locator('button').last.click()
        t.get_by_label('B 组门槛').select_option('2')
        t.get_by_label('未达标时搁置首手再抽一次').check()
        expect(loc('.tune-advanced')).to_contain_text('约分后')
        old=loc('.tune-odds strong').last.inner_text()
        shot('odds','.tune-math')
        loc('.tune-advanced summary').click()
        loc('.tune-counter button').first.click()
        expect(loc('.tune-title')).to_contain_text('49 / 50')
        expect(t.get_by_role('button',name='保存方案',exact=True)).to_be_disabled()
        assert loc('.tune-odds strong').last.inner_text()!=old
        click('撤销')
        assert loc('.tune-odds strong').last.inner_text()==old
        loc('.tune-counter select').first.select_option('3')
        click('全卡池')
        target=loc('.tune-row').filter(has=t.locator('.tune-base',has_text='0')).filter(has_not_text='COLOR').first
        target.locator('.tune-counter select').select_option('1')
        expect(loc('.tune-compare')).to_be_visible()
        click('牌表')
        shot('adjusted','.tune-title')
        click('问模型 ↑')
        t.get_by_label('组牌问题').fill('对比两套起手')
        click('查看发送内容')
        before=t.get_by_label('发送内容',exact=True).input_value()
        assert '当前 50 张' in before and '4→3' in before and '0→1' in before
        t.get_by_label('附上已选卡的效果和触发原文').check()
        question=t.get_by_label('发送内容',exact=True).input_value()
        assert len(question)>len(before)
        click('复制到对话')
        loc('.tune-consult summary').click()
        t.get_by_label('接口地址').fill('https://api.example.test/v1')
        t.get_by_label('模型名称').fill('test-model')
        t.get_by_label('密钥（可选）').fill('test-only-fixture')
        assert not sent
        click('发送给 api.example.test')
        expect(loc('.tune-response')).to_contain_text('模拟建议')
        assert len(sent)==1 and sent[0]['messages'][0]['content']==question
        assert t.evaluate("!JSON.stringify([localStorage,sessionStorage]).includes('test-only-fixture')")
        click('清除连接信息')
        loc('.tune-consult summary').click()
        click('收起内容')
        shot('ask','.tune-bot')
        loc('.tune-row.edited').first.locator('.tune-counter button').first.click()
        expect(loc('.tune-response')).to_contain_text('先前版本')
        click('撤销')
        click('保存方案')
        click('微调版 vs 原方案 →')
        expect(t.get_by_label('AI A卡组')).to_have_value(re.compile('.*微调.*'))
        click('10 局')
        click('运行 10 局')
        expect(loc('.prism-record')).to_have_count(10)
        with t.expect_download() as dl:click('完整记录')
        matches=json.load(open(dl.value.path()))
        for g in matches:
            a,b=g['setup']['sides']
            assert '微调' in a['label'] and '微调' not in b['label']
            assert sum(abs(a['recipe'].get(k,0)-b['recipe'].get(k,0)) for k in set(a['recipe'])|set(b['recipe']))==2
            assert all(step['trace']['top'] for step in g['steps'])
        expect(loc('.pair-report')).to_contain_text('5 组完整对照')
        loc('.ur-head').click()
        loc('.ur-unit summary').first.click()
        expect(loc('.ur-link').first).to_be_visible()
        shot('card-samples','.ur-panel')
        loc('.cd-head').click()
        loc('.cd-move').first.click()
        expect(loc('.cd-result')).to_be_visible()
        shot('batch','.cd-panel')
        click('循环赛')
        t.get_by_label('B 队作品').select_option('JJK')
        t.get_by_label('C 队作品').select_option('KMY')
        click('2 局')
        shot('league')
        click('开始循环赛')
        expect(loc('.lg-game')).to_have_count(6,timeout=20000)
        shot('results','.lg-team')
        loc('.lg-game').first.click()
        expect(loc('.decision-lab')).to_be_visible()
        sel=t.get_by_label('选择复盘步骤')
        for i in range(6):
            sel.select_option(str(i))
            if loc('.dl-action button').count():break
        t.get_by_label('选择替代行动').select_option(index=0)
        expect(loc('.dr')).to_contain_text('当时的 AI 推荐')
        shot('branch','.decision-lab')
        click('从改走后继续实操')
        click('暂停并返回')
        loc('.prism-modes').get_by_role('button',name='人机练习',exact=True).click()
        t.get_by_label('对手作品').select_option('JJK')
        t.get_by_role('switch',name='深思模式').click()
        t.get_by_role('switch',name='指导 AI',exact=True).click()
        shot('arena')
        click('开始人机练习')
        click('替换并开始')
        click('AI 建议')
        shot('advice')
        click('采纳建议')
        loc('.prism-advice').filter(has_text='AI 计划').wait_for()
        if loc('.prism-hand button:not(.locked)').count():
            loc('.prism-hand button:not(.locked)').first.click()
            click('选择左路')
            if not t.get_by_role('button',name='纠正并执行').count():click('选择右路')
        else:
            raise AssertionError('opponent opening cannot act')
        t.get_by_label('纠正说明').fill('深思测试')
        click('纠正并执行')
        nav('我的卡组')
        with t.expect_download() as dl:click('导出完整备份')
        path=dl.value.path()
        archive=json.load(open(path))
        assert len(archive['matches'])==16 and len(archive['lessons'])==1 and archive['scratch'][0]['game']['setup']['thinking']
        assert 'test-only-fixture' not in path.read_text()
        t.get_by_label('选择完整备份文件').set_input_files(path)
        loc('.backup-popup').wait_for()
        shot('backup')
        t.keyboard.press('Escape')
        nav('智能组牌')
        expect(loc('.tune-row.edited')).to_have_count(2)
        expect(t.get_by_label('B 组门槛')).to_have_value('2')
        expect(loc('.tune-response')).to_contain_text('模拟建议')
        assert not errors,errors
    except Exception:
        print(errors,loc('body').inner_text()[-570:],flush=True)
        t.screenshot(path=OUT/f'studio-failure-{width}.jpg')
        raise
    finally:ctx.close()
if __name__=='__main__':
    with sync_playwright() as p:
        b=p.chromium.launch(executable_path=os.environ.get('STUDIO_BROWSER','/usr/bin/chromium'),args=['--no-sandbox'])
        for size in [(1366,910),(375,812)]:run(b,*size)
        b.close()
