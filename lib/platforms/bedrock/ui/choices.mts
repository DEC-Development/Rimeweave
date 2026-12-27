import type { Color } from "../../../../sdk/ui/index.mts";
import type { screenWidgets } from "./screen-widgets.mts";

// The first two collection entries are actual actions. Each row has a label,
// five cells and a counter. Preview labels follow the last row.
const rows = 7,
  stride = 7,
  details = 2 + 4 * stride,
  captions = 2 + rows * stride;
const colors = [
  "0a1120",
  "182638",
  "44e4cd",
  "103b46",
  "ffbf61",
  "463322",
  "54758a",
  "304155",
  "edf3ff",
];
const cols = 36,
  lines = 32;
export function choiceSource(id: string) {
  return `
const choiceReplies=new Map();
const previewColors=${JSON.stringify(colors)};
function choices(op,{id,title,rows,draw,skin}){
  const active=choiceReplies.get(id);
  if(op==="read"){
    const result=active?.result;
    if(result!==undefined){
      if(result.startsWith("~"))delete active.result;
      else choiceReplies.delete(id);
    }
    return result;
  }
  if(op==="open")choiceReplies.set(id,{title,rows,skin,values:rows.map(row=>row.selected)});
  const pending=choiceReplies.get(id);
  if(!pending)return;
  nativeSystem.run(async()=>{
    if(choiceReplies.get(id)!==pending)return;
    try{
      const {values,skin}=pending,actions=[];
      const form=new ActionFormData().title("rw.${id}.choices");
      const add=(text,action,selected=false)=>{
        actions.push(action);
        if(skin&&(action||actions.length<=2))form.button(text,(selected?skin.selected:skin.button).slice(0,-4));
        else if(action||selected)form.button(text,"textures/ui/rw_${id}_screens_"+(selected?"135352":"1b283b"));
        else form.button(text||" ");
      };
      add("取消");add("完成",undefined,true);
      const labels=draw.filter(d=>d.kind==="text"&&d.x<90);
      const details=draw.filter(d=>d.kind==="text"&&d.x>=90);
      for(let i=0;i<${rows};i++){
        // Reuse one hidden row on short forms. Keep the button and pixel indices stable.
        if(i===4&&pending.rows.length<=2){
          for(let j=0;j<5;j++)add(details[j]?.text);
          add(draw.find(d=>d.kind==="image"&&d.x<90)?.texture.slice(0,-4));
          add(skin?.background.slice(0,-4));
          continue;
        }
        const row=pending.rows[i],list=row?.choices??[],index=values[i];
        add(row?.label);
        for(let j=0;j<5;j++){
          if(list.length>5){
            if(j===0)add("−",[i,Math.max(0,index-1)]);
            else if(j===4)add("+",[i,Math.min(list.length-1,index+1)]);
            else add("");
          }else if(j<list.length)add(list[j],[i,j],j===index);
          else add("");
        }
        add(list.length>5?list[index]:"");
      }
      for(let i=0;i<3;i++)add(labels[i]?.text);
      add(pending.title);
      if(skin){
        // JSON UI has fixed RGB labels but bindable alpha. Composite the nested
        // channel masks over black, from the brightest channel to white.
        const tint=hex=>{
          const rgb=[1,3,5].map(i=>parseInt(hex.slice(i,i+2),16));
          let result="";
          for(let mask=1;mask<=7;mask++){
            let low=0,high=255;
            rgb.forEach((v,i)=>{
              if(mask&(1<<i))high=Math.min(high,v);
              else low=Math.max(low,v);
            });
            result+=1000+(high>low?Math.round(1000*(high-low)/(255-low)):0);
          }
          return result;
        };
        const count=i=>Math.min(6,pending.rows[i]?.choices.length??0);
        form.body("t"+count(0)+count(1)+tint(skin.ink)+tint(skin.label)+skin.hover.slice(0,-4));
      }else{
        // Sample the shared preview in two-pixel cells. Keep captions as native text.
        const pixels=Array(${cols * lines}).fill("0");
        for(const d of draw){
          if(d.kind!=="rect")continue;
          const color=previewColors.indexOf(d.color.slice(1,7).toLowerCase());
          for(let y=Math.max(0,Math.floor((d.y-21)/2));y<Math.min(${lines},Math.ceil((d.y-21+d.height)/2));y++)
            for(let x=Math.max(0,Math.floor((d.x-9)/2));x<Math.min(${cols},Math.ceil((d.x-9+d.width)/2));x++)
              pixels[y*${cols}+x]=String(color<0?8:color);
        }
        // Keep each slice short, with a nonnumeric prefix for JSON UI string math.
        for(let y=0;y<${lines};y++)add("p"+pixels.slice(y*${cols},(y+1)*${cols}).join(""));
        form.body(pending.rows.length<=4?"s":"l");
      }
      const answer=await form.show(nativeEntity(id));
      if(choiceReplies.get(id)!==pending)return;
      const n=answer.selection;
      if(answer.canceled||n===0)pending.result="";
      else if(n===1)pending.result=JSON.stringify(values);
      else if(actions[n]){
        const [i,j]=actions[n];values[i]=j;
        pending.result="~"+JSON.stringify(values);
      }else pending.result="";
    }catch(error){pending.result="";console.warn("Choice screen: "+String(error));}
  });
}
nativeWorld.afterEvents.playerLeave.subscribe(e=>choiceReplies.delete(e.playerId));
`;
}

type Control = Record<string, unknown>;
const pos = (x: number, y: number, w: number, h: number) => ({
  anchor_from: "top_left",
  anchor_to: "top_left",
  offset: [x, y],
  size: [w, h],
});
const bind = (name: string, to: string) => ({
  binding_type: "collection",
  binding_collection_name: "form_buttons",
  binding_name: name,
  binding_name_override: to,
});
const view = (source: string, target: string) => ({
  binding_type: "view",
  source_property_name: source,
  target_property_name: target,
});
const rgb = (hex: string) => [0, 2, 4].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255);
export function choicePanel(id: string, widgets: ReturnType<typeof screenWidgets>) {
  let controls: Control[] = [];
  const add = (name: string, control: Control) => controls.push({ [name]: control });
  const box = (color: Color, x: number, y: number, w: number, h: number, layer = 1) => ({
    type: "image",
    texture: widgets.solid(color),
    fill: true,
    keep_ratio: false,
    ...pos(x, y, w, h),
    layer,
  });
  const text = (color: string | number[], bindings: Control[] = []) => ({
    type: "label",
    text: "#text",
    text_alignment: "center",
    localize: false,
    shadow: false,
    color: typeof color === "string" ? rgb(color) : color,
    layer: 5,
    bindings: [bind("#form_button_text", "#text"), ...bindings],
  });
  // Bedrock consumes collection_index only on children of a collection.
  // Position the stack, keeping both the label and click inside its indexed cell.
  function cell(index: number, x: number, y: number, w: number, h: number, content: Control) {
    add("slot_" + index, {
      type: "stack_panel",
      orientation: "horizontal",
      collection_name: "form_buttons",
      ...pos(x, y, w, h),
      layer: 5,
      controls: [{ cell: { type: "panel", size: [w, h], collection_index: index, ...content } }],
    });
  }
  function label(index: number, x: number, y: number, w: number, color: string) {
    cell(index, x, y, w, 16, { controls: [{ label: text(color) }] });
  }
  // The textured body starts with 't', two row counts and seven four-digit
  // alpha values per color. The rest is the common hover texture path.
  const prefixText = (n: number) => `(%.${n}s * #form_text)`;
  const field = (i: number, n: number) => `(${prefixText(i + n)} - ${prefixText(i)})`;
  const tintBytes = 7 * 4;
  function skinText(color: "ink" | "label", left = false) {
    const start = color === "ink" ? 3 : 3 + tintBytes;
    return Array.from({ length: 8 }, (_, mask) => {
      const rgb = [mask & 1, (mask >> 1) & 1, (mask >> 2) & 1];
      const bindings: Control[] = [];
      if (mask) {
        const alpha = field(start + (mask - 1) * 4, 4);
        bindings.push({ binding_name: "#form_text" }, view(`((${alpha} - 1000) * 0.001)`, "#alpha"));
      }
      return { ["text_" + mask]: {
        ...text(rgb, bindings),
        layer: 5 + mask,
        text_alignment: left ? "left" : "center",
      } };
    });
  }
  function previewIcon() {
    cell(details + 5, 33, 62, 40, 40, {
      controls: [{ icon: {
        type: "image", size: [40, 40], layer: 8,
        bindings: [bind("#form_button_text", "#texture"), view("(not (#texture = ' '))", "#visible")],
      } }],
    });
  }
  function button(index: number, x: number, y: number, w: number, skinned = false) {
    const face = (hover: boolean) => skinned ? {
      type: "image",
      layer: 1,
      size: [w, 19],
      keep_ratio: false,
      fill: true,
      bindings: hover
        ? [{ binding_name: "#form_text" }, view(`(#form_text - ${prefixText(3 + 2 * tintBytes)})`, "#texture")]
        : [bind("#form_button_texture", "#texture")],
    } : ({
      type: "panel",
      size: [w, 19],
      controls: [
        { edge: box(hover ? "#f9cf86" : "#364459", 0, 0, w, 19) },
        {
          fill: {
            ...box("#1b283b", 1, 1, w - 2, 17, 2),
            ...(hover
              ? { texture: widgets.solid("#33445a") }
              : index === 0
                ? {}
                : { bindings: [bind("#form_button_texture", "#texture")] }),
          },
        },
        { title: text("edf4ff") },
      ],
    });
    cell(index, x, y, w, 19, {
      bindings: [bind("#form_button_text", "#value"), view("(not (#value = ' '))", "#visible")],
      controls: [
        {
          select: {
            type: "button",
            size: [w, 19],
            hover_enabled: true,
            default_control: "idle",
            hover_control: "hover",
            pressed_control: "hover",
            button_mappings: [
              {
                from_button_id: "button.menu_select",
                to_button_id: "button.form_button_click",
                mapping_type: "pressed",
              },
              {
                from_button_id: "button.menu_ok",
                to_button_id: "button.form_button_click",
                mapping_type: "focused",
              },
            ],
            bindings: [
              { binding_type: "collection_details", binding_collection_name: "form_buttons" },
            ],
            controls: [{ idle: face(false) }, { hover: face(true) }],
          },
        },
        ...(skinned ? skinText("label") : []),
      ],
    });
  }
  widgets.solid("#135352");
  const W = 360,
    H = 202;
  add("border", box("#465570", -1, -1, W + 2, H + 2));
  add("body", box("#111a2a", 0, 0, W, H, 2));
  add("header", box("#1a293c", 0, 0, W, 22, 3));
  add("accent", box("#43e6da", 0, 0, 3, 22, 4));
  label(captions + 3, 8, 3, W - 16, "d7fefa");
  add("preview", box("#0a1120", 8, 29, 90, 133, 3));
  label(captions, 8, 31, 90, "9affea");
  label(captions + 1, 8, 115, 90, "edf3ff");
  label(captions + 2, 8, 139, 90, "ffd287");
  add("divider", box("#29394c", 9, 167, W - 18, 1, 3));
  const root = controls;
  for (const compact of [true, false]) {
    controls = [];
    for (let i = 0; i < (compact ? 4 : rows); i++) {
      const start = 2 + i * stride,
        y = compact ? 38 + i * 32 : 28 + i * 19;
      label(start, 102, y + 1, 40, "c1ccdd");
      for (let j = 0; j < 5; j++) button(start + 1 + j, 146 + j * 42, y, 39);
      label(start + 6, 191, y + 1, 115, "ffcc66");
    }
    if (compact) {
      for (let i = 0; i < 5; i++) label(details + i, 104, 89 + i * 15, W - 112, i === 0 ? "9affea" : "edf3ff");
      previewIcon();
    }
    root.push({
      [compact ? "short_rows" : "long_rows"]: {
        type: "panel",
        size: [W, H],
        layer: 4,
        bindings: [
          { binding_name: "#form_text" },
          view(`((%.1s * #form_text) = '${compact ? "s" : "l"}')`, "#visible"),
        ],
        controls,
      },
    });
  }
  controls = root;
  button(0, W - 158, H - 27, 67);
  button(1, W - 86, H - 27, 75);
  const prefix = "textures/ui/rw_" + id + "_choice_";
  const slice = (n: number) => `(%.${n}s * #form_button_text)`;
  for (let y = 0; y < lines; y++) {
    const pixels: Control[] = [];
    for (let x = 0; x < cols; x++) {
      pixels.push({
        ["pixel_" + x]: {
          type: "image",
          ...pos(2 * x, 0, 2, 2),
          keep_ratio: false,
          fill: true,
          bindings: [
            {
              binding_type: "collection",
              binding_collection_name: "form_buttons",
              binding_name: "#form_button_text",
            },
            view(`('${prefix}' + (${slice(x + 2)} - ${slice(x + 1)}))`, "#texture"),
          ],
        },
      });
    }
    cell(captions + 4 + y, 17, 49 + 2 * y, 2 * cols, 2, { controls: pixels });
  }
  const panel = (visible: string, children: Control[]) => ({
    type: "panel",
    size: [W, H],
    bindings: [{ binding_name: "#form_text" }, view(visible, "#visible")],
    controls: children,
  });
  const skinned: Control[] = [];
  controls = skinned;
  cell(details + 6, 0, 0, W, H, {
    controls: [{ background: {
      type: "image", size: [W, H], keep_ratio: false, fill: true,
      bindings: [bind("#form_button_text", "#texture")],
    } }],
  });
  previewIcon();
  for (const [i, y] of [41, 124, 144].entries()) {
    cell(captions + i, 8, y - 8, 90, 16, { controls: skinText("label") });
  }
  cell(captions + 3, 114, 8, 230, 16, { controls: skinText("ink") });
  for (let i = 0; i < 5; i++) {
    cell(details + i, 116, 84 + 16 * i, 228, 16, { controls: skinText("ink", true) });
  }
  for (let i = 0; i < 2; i++) {
    const start = 2 + i * stride, y = 30 + 23 * i;
    cell(start, 104, y + 2, 40, 16, { controls: skinText("ink") });
    for (let count = 1; count <= 6; count++) {
      controls = [];
      if (count === 6) {
        button(start + 1, 146, y, 27, true);
        button(start + 5, 317, y, 27, true);
        cell(start + 6, 173, y + 2, 144, 16, { controls: skinText("ink") });
      } else {
        const x = (j: number) => 146 + Math.floor(201 * j / count);
        for (let j = 0; j < count; j++) button(start + 1 + j, x(j), y, x(j + 1) - x(j) - 3, true);
      }
      skinned.push({ ["row_" + i + "_" + count]: panel(`(${field(1 + i, 1)} = '${count}')`, controls) });
    }
    controls = skinned;
  }
  button(0, 187, 171, 69, true);
  button(1, 263, 171, 77, true);
  const textured = `(${prefixText(1)} = 't')`;
  return {
    choices: {
      type: "panel",
      size: [W, H],
      layer: 50,
      bindings: [
        { binding_name: "#title_text" },
        view(`(#title_text = 'rw.${id}.choices')`, "#visible"),
      ],
      controls: [
        { plain: panel(`(not ${textured})`, root) },
        { skinned: panel(textured, skinned) },
      ],
    },
  };
}
export { colors as choiceColors };
