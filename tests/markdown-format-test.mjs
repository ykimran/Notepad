import assert from 'node:assert/strict';
import {Marked} from '../dist/marked.esm.js';
import {calloutTypes,readCalloutHeader,installMarkdownFormatting,festiveWhatsNew,calloutHTML} from '../dist/markdown-format.js';
for(const type of Object.keys(calloutTypes)){
 const header=readCalloutHeader('[!'+type.toUpperCase()+']');
 assert.equal(header.type,type);assert.equal(header.fold,'');
 assert.match(calloutHTML(header),new RegExp('data-callout="'+type+'"'));
}
assert.deepEqual(readCalloutHeader('[!CAUTION]- Electrical safety'),{type:'caution',fold:'-',title:'Electrical safety',custom:true});
assert.equal(readCalloutHeader('Ordinary quotation'),null);
assert.equal(readCalloutHeader('[!WARNING] trailing title').title,'trailing title');
const p=installMarkdownFormatting(new Marked({gfm:true,breaks:true}));
const html=p.parse('> [!CAUTION]- Electrical safety\n> Never press **B**.\n>\n> - ==**Keep safe**==\n>   - nested\n>\n> > [!TIP]+ Helpful\n> > *More context*.\n\n> An ordinary quote\n\nUse ==V=IR== in calculations.\n\n`==code==`');
assert.match(html,/<details data-callout="caution" data-callout-fold="-">/);
assert.match(html,/<summary data-callout-title="" contenteditable="false" data-callout-custom="">Electrical safety<\/summary>/);
assert.match(html,/<strong>B<\/strong>/);
assert.match(html,/<mark><strong>Keep safe<\/strong><\/mark>/);
assert.match(html,/<details data-callout="tip" data-callout-fold="\+" open>/);
assert.match(html,/<blockquote>\s*<p>An ordinary quote<\/p>/);
assert.match(html,/<mark>V=IR<\/mark>/);
assert.match(html,/<code>==code==<\/code>/);
assert.match(calloutHTML(readCalloutHeader('[!NOTE] <img src=x>')),/&lt;img src=x&gt;/);
assert.equal(festiveWhatsNew(new Date(2026,11,27)),false);
assert.equal(festiveWhatsNew(new Date(2026,11,28)),true);
assert.equal(festiveWhatsNew(new Date(2027,0,31,23,59,59)),true);
assert.equal(festiveWhatsNew(new Date(2027,1,1)),false);
console.log('PASS callout types, aliases, folds, nested blocks, titles, highlights, code and local New Year expiry');
