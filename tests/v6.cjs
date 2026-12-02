const fs = require('node:fs');
const assert = require('node:assert/strict');
const { PineTS } = require('pinets');
const source = fs.readFileSync('./outputs/tradingview-fvg-poi-levels-v6.pine', 'utf8');
const start = Date.UTC(2000, 0, 1);
function fixture(frame) {
    const stamp = i => frame === 'M' ? Date.UTC(2000, i, 1) :
        start + i * ({W: 10080, D: 1440, '240': 240, '60': 60, '5': 5, '1': 1}[frame]) * 60000;
    return Array.from({length:32}, (_, i) => ({
        open:102, close:103, high:i === 17 ? 120 : 105, low:i === 0 ? 65 : i === 10 ? 80 : 100,
        openTime:stamp(i), closeTime:stamp(i+1), volume:100
    }));
}
async function run() {
    for (const frame of ['1','5','60','240','D','W','M']) {
        const bars = fixture(frame);
        const {plots} = await new PineTS(bars, 'TEST', frame).run(source);
        const labels = plots.__labels__.data[0].value.filter(l=>l.style==="style_circle");
        assert.deepEqual(labels.map(({x,y})=>[x,y]), [[bars[17].openTime,120],[bars[0].openTime,65]]);
        for (const [name, index, price] of [['Вершины',17,120],['Впадины',10,80]]) {
            const plot = plots[name];
            const hits = plot.data.filter(p=>p.value===price);
            assert.equal(hits.length,1);
            const point = hits[0];
            const offset = point.options?.offset ?? plot.options?.offset;
            assert.equal(offset,-3);
            assert.equal(point.time,bars[index+3].openTime);
        }
        const zones = plots.__boxes__.data[0].value;
        assert.ok(zones.some(z=>z.left===bars[10].openTime && z.bottom===80 && z.top===102));
        assert.ok(zones.some(z=>z.left===bars[17].openTime && z.top===120 && z.bottom===103));
        assert.ok(zones.every(z=>z.right===bars[31].openTime));
        console.log(frame, 'OK');
    }
    for(const [mode, expected] of [['У прошлой свечи', [[fixture("W")[30].openTime,105],[fixture("W")[30].openTime,100]]], ['Выключить',[]]]) {
        const modified = source.replace('input.string("За всю выбранную историю"', 'input.string("'+mode+'"');
        const result = await new PineTS(fixture('W'),'TEST','W').run(modified);
        assert.deepEqual(result.plots.__labels__.data[0].value.filter(l=>l.style==="style_circle").map(({x,y})=>[x,y]),expected);
    }
    for(const bullish of [true,false]) {
        const prefix = fixture('60').map(()=>[100,101,99,100]);
        const gap = [...prefix,[100,115,100,112],[113,116,111,114],[111,114,107,110]];
        for (const filled of [false,true]) {
            const seq = filled ? [...gap,[109,112,101,107]] : gap;
            const bars = seq.map(([o,h,l,c],i)=>{
                const [open,high,low,close]=bullish?[o,h,l,c]:[200-o,200-l,200-h,200-c];
                return {open,high,low,close,volume:100,openTime:start+i*3600000,closeTime:start+(i+1)*3600000};
            });
            const {plots} = await new PineTS(bars,'TEST','60').run(source);
            const remaining=plots.__boxes__.data[0].value.find(z=>z.left===bars[31].openTime && z.text.startsWith('FVG'));
            if(filled) assert.equal(remaining, undefined);
            else assert.deepEqual([remaining.top,remaining.bottom,remaining.right],bullish?[107,101,bars[34].openTime]:[99,93,bars[34].openTime]);
        }
    }
    console.log('Optional extremes, bull/bear FVG partial and full fill OK.');
    const barsOf = rows => rows.map(([open,high,low,close], i) => ({
        open,high,low,close,volume:1,openTime:start+i*60000,closeTime:start+(i+1)*60000
    }));
    const test = async (bars, settings={}) => {
        let code = source;
        for (const [key,value] of Object.entries(settings)) {
            const declaration = new RegExp('(' + key + ' = input\\.\\w+\\()([^,]+)');
            assert.match(code, declaration);
            code = code.replace(declaration, (_, prefix) => prefix + JSON.stringify(value));
        }
        return (await new PineTS(bars,'TEST','1').run(code)).plots;
    };
    const boxesOf = plots => plots.__boxes__.data[0].value;
    const prefix = Array.from({length:28},()=>[110,112,108,110]);
    const partial = [...prefix,[104,109,100,106],[106,109,102,107],[107,109,103,107],[107,109,102,107]];
    const gone = [...partial,[107,110,105,109]];
    const touched = [...gone,[107,110,104,109]];
    for (const buy of [true,false]) {
        for (const [seq,isTested] of [[partial,false],[gone,false],[touched,true]]) {
            const bars=barsOf(buy?seq:seq.map(([o,h,l,c])=>[200-o,200-l,200-h,200-c]));
            const find=plots=>boxesOf(plots).find(z=>z.left===bars[28].openTime && (buy?z.bottom===100:z.top===100));
            const visible=find(await test(bars));
            assert.ok(visible);
            assert.equal(visible.border_style,isTested?'style_dashed':'style_solid');
            const filtered=find(await test(bars,{hideTested:true}));
            assert.equal(Boolean(filtered),!isTested);
            if(filtered) assert.deepEqual({...filtered,id:0},{...visible,id:0});
        }
    }
    const many = barsOf(Array.from({length:12050},(_,i)=>{
        const n=100+i/200+Math.sin(i/3)*2+Math.cos(i/19)*4;
        return [n,n+(i===12?250:2),n-1,n+0.5];
    }));
    const long = await test(many,{historyBars:12037});
    assert.notEqual(long.__labels__.data[0].value.find(l=>l.style==="style_circle").x,many[12].openTime);
    const longer = await test(many,{historyBars:12038});
    assert.equal(longer.__labels__.data[0].value.find(l=>l.style==="style_circle").x,many[12].openTime);
    const id = z=>[z.left,z.top,z.bottom,z.right,z.text];
    const sample=many.slice(0,600);
    const all=await test(sample);
    const fresh=await test(sample,{hideTested:true});
    assert.deepEqual(boxesOf(fresh).map(id),boxesOf(all).filter(z=>z.border_style!=='style_dashed').map(id));
    const withoutPointNoise=await test(sample,{pointDetail:'Поменьше'});
    assert.deepEqual(boxesOf(all).map(id),boxesOf(withoutPointNoise).map(id));
    for(const [key, unaffected] of [['gapDetail',z=>!z.text],['poiDetail',z=>Boolean(z.text)]]) {
        const changed=await test(sample,{[key]:'Побольше'});
        assert.deepEqual(boxesOf(changed).filter(unaffected).map(id),boxesOf(all).filter(unaffected).map(id));
        assert.deepEqual(changed['Вершины'].data,all['Вершины'].data);
    }
    const styled=boxesOf(await test(sample,{poiFill:false,poiBorder:false,gapFill:false,gapBorder:false,gapCaption:false}));
    assert.ok(styled.length);
    for(const z of styled){
        assert.ok([NaN,null,undefined,'','na','transparent','#00000000'].includes(z.border_color),JSON.stringify(z));
        assert.ok([NaN,null,undefined,'','na','transparent','#00000000'].includes(z.bgcolor),JSON.stringify(z));
        assert.equal(z.text,'');
    }
    console.log('Retest toggles, layer independence, box style and 12,038-bar window passed.');
}
run().catch(e=>{console.error(e.stack.split('\n').slice(0,12).join('\n'));process.exitCode=1;});
