import type { ScreenPlan } from "../../../compiler/ui/screen.mts";
import type { Files } from "../../../build/artifacts.mts";
import type { Config } from "../../../project/types.mts";
import { registerContainerUiFile } from "../../bedrock/storage/container-ui.mts";
import { screenWidgets } from "../../bedrock/ui/screen-widgets.mts";

export function neteaseScreens(c: Config, plans: ScreenPlan[], files: Files) {
  if (!plans.length) return;
  const namespace = "rw_" + c.id + "_screens",
    rp = "resource_pack";
  const file = "ui/" + namespace + ".json";
  registerContainerUiFile(files, rp, file);
  const widgets = screenWidgets(files, rp, namespace, namespace);
  const screens: Record<string, unknown> = { namespace };
  for (const plan of plans) {
    const { width, height } = plan;
    function image(
      name: string,
      texture: string,
      x: number,
      y: number,
      w: number,
      h: number,
      layer: number,
      visible: boolean,
    ) {
      return {
        [name]: {
          type: "image",
          texture,
          keep_ratio: false,
          fill: true,
          anchor_from: "top_left",
          anchor_to: "center",
          offset: [x, y],
          size: [w, h],
          layer,
          visible,
        },
      };
    }
    const grid = plan.grid;
    screens[plan.id] = {
      type: "screen",
      is_showing_menu: true,
      should_steal_mouse: true,
      controls: [
        {
          board: {
            type: "panel",
            size: [width, height],
            controls: [
              {
                background: {
                  type: "image",
                  texture: widgets.background,
                  size: [width + 28, height + 48],
                  layer: 1,
                },
              },
              {
                caption: {
                  type: "label",
                  text: plan.title,
                  localize: false,
                  layer: 3,
                  anchor_from: "top_middle",
                  anchor_to: "center",
                  offset: [0, -12],
                },
              },
              {
                close: {
                  type: "button",
                  size: [16, 16],
                  layer: 12,
                  anchor_from: "top_right",
                  anchor_to: "center",
                  offset: [6, -12],
                  controls: [{ icon: { type: "label", text: "X" } }],
                },
              },
              ...widgets.controls(plan),
              ...plan.edges.map((e) =>
                image("line_" + e.a + "_" + e.b, e.texture, e.x, e.y, e.width, e.height, 3, false),
              ),
              ...plan.points.flatMap((p) => [
                { ["dot_" + p.id]: widgets.dot(plan, p, false) },
                { ["lit_" + p.id]: { ...widgets.dot(plan, p, true), visible: false, layer: 5 } },
              ]),
              ...(grid
                ? [
                    {
                      input: {
                        type: "button",
                        anchor_from: "top_left",
                        anchor_to: "top_left",
                        offset: [grid.x, grid.y],
                        size: [grid.size, grid.size],
                        layer: 7,
                      },
                    },
                  ]
                : []),
            ],
          },
        },
      ],
    };
  }
  files[rp + "/" + file] = JSON.stringify({ ...screens, ...widgets.animations });
  files["behavior_pack/rimeweave_" + c.id + "/screens.py"] = `# -*- coding: utf-8 -*-
import json
import mod.client.extraClientApi as api

NS = "${c.id}"
PLANS = json.loads(${JSON.stringify(JSON.stringify(plans.map(({ id, title, points, edges, sequence, radius }) => ({ id, title, points, edges, sequence, radius }))))})
BY_ID = dict((p["id"], p) for p in PLANS)

class ScreenClient(api.GetClientSystemCls()):
    def __init__(self, namespace, name):
        super(ScreenClient,self).__init__(namespace,name)
        self.ready, self.pending = False, None
        self.ListenForEvent(NS,"Rules","OpenScreen",self,self.open_screen)
        self.ListenForEvent(api.GetEngineNamespace(),api.GetEngineSystemName(),"UiInitFinished",self,self.register)

    def register(self, event):
        for plan in PLANS:
            api.RegisterUI(NS,plan["id"],"rimeweave_${c.id}.screens.Screen","${namespace}."+plan["id"])
        self.ready = True
        if self.pending:
            self.open_screen(self.pending)
            self.pending = None

    def open_screen(self, event):
        if not self.ready:
            self.pending = event
            return
        plan = BY_ID.get(event.get("id"))
        if plan:
            api.PushScreen(NS,plan["id"],{"plan":plan})

class Screen(api.GetScreenNodeCls()):
    def __init__(self, namespace, name, params):
        super(Screen,self).__init__(namespace,name,params)
        self.plan = params["plan"]
        self.path, self.last = [], None
        self.via = dict(((e["a"],e["b"]),e["via"]) for e in self.plan["edges"])

    def Create(self):
        close = self.GetBaseUIControl("/board/close").asButton()
        close.AddTouchEventParams({"isSwallow":True})
        close.SetButtonTouchUpCallback(lambda event: api.PopScreen())
        if not self.plan["points"]:
            return
        self.motion = api.GetEngineCompFactory().CreateActorMotion(api.GetLocalPlayerId())
        self.board = self.GetBaseUIControl("/board")
        self.caption = self.GetBaseUIControl("/board/caption").asLabel()
        button = self.GetBaseUIControl("/board/input").asButton()
        button.AddTouchEventParams({"isSwallow":True})
        button.SetButtonTouchDownCallback(self.down)
        button.SetButtonTouchMoveCallback(self.move)
        button.SetButtonTouchUpCallback(self.up)
        button.SetButtonTouchCancelCallback(self.cancel)

    def Update(self):
        if self.last is not None:
            mouse = self.motion.GetMousePosition()
            if mouse is not None:
                self.trace(mouse)

    def cancel(self, event):
        for i, dot in enumerate(self.path):
            self.visible("lit_%d" % dot, False)
            self.visible("dot_%d" % dot, True)
            if i:
                self.visible(self.line(self.path[i-1],dot), False)
        self.path, self.last = [], None
        self.caption.SetText(self.plan["title"])

    def down(self, event):
        self.cancel(event)
        self.trace((event["TouchPosX"],event["TouchPosY"]))
        self.caption.SetText(u"松开提交")

    def move(self, event):
        if self.last is not None:
            self.trace((event["TouchPosX"],event["TouchPosY"]))

    def up(self, event):
        if self.last is None:
            return
        self.move(event)
        self.last = None
        self.caption.SetText(u"已解锁" if self.path==self.plan["sequence"] else u"图案错误，重新画")

    def visible(self, name, value):
        self.GetBaseUIControl("/board/"+name).SetVisible(value)

    def line(self,a,b):
        return "line_%d_%d" % (min(a,b),max(a,b))

    def add(self, dot):
        if self.path:
            self.visible(self.line(self.path[-1],dot),True)
        self.visible("dot_%d" % dot,False)
        self.visible("lit_%d" % dot,True)
        self.path.append(dot)

    def trace(self, pos):
        ox,oy = self.board.GetGlobalPosition()
        x,y = pos[0]-ox,pos[1]-oy
        ax,ay = self.last or (x,y)
        dx,dy = x-ax,y-ay
        length = float(dx*dx+dy*dy)
        hits = []
        for p in self.plan["points"]:
            px,py = p["x"]-ax,p["y"]-ay
            t = min(1,max(0,(px*dx+py*dy)/length)) if length else 0
            if (px-t*dx)**2+(py-t*dy)**2 <= self.plan["radius"]**2:
                hits.append((t,p["id"]))
        for _,dot in sorted(hits):
            if dot in self.path:
                continue
            if self.path:
                via = self.via[tuple(sorted((self.path[-1],dot)))]
                if via and via not in self.path:
                    self.add(via)
            self.add(dot)
        self.last = (x,y)
`;
}
