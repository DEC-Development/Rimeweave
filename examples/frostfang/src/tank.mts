import { defineEntity } from "@dec-development/rimeweave/entity";
import { defineItem } from "@dec-development/rimeweave/item";
import { vec, world, type Entity, type Player } from "@dec-development/rimeweave/runtime";
import { Chassis, Turret } from "./drive.mts";
import { Cannon } from "./cannon.mts";
import { model, updateModel } from "./model.mts";

// 每辆车独立保存履带速度、炮塔朝向和装填进度。
class Tank {
  readonly chassis: Chassis;
  readonly turret: Turret;
  readonly cannon = new Cannon();

  private parked = false;

  constructor(yaw: number) {
    this.chassis = new Chassis(yaw);
    this.turret = new Turret(yaw);
  }

  tick(hull: Entity) {
    const rider = hull.passengers[0];
    const driver = rider && world.getPlayer(rider.id);
    const input = driver?.movement.input;

    this.cannon.reload();
    if (!driver && this.parked && this.cannon.ready) return;

    // 键盘控制履带，鼠标控制炮塔。下车后松开油门，让履带自然停下。
    const velocity = this.chassis.drive(input?.forward ?? 0, input?.right ?? 0);
    hull.rotation = { yaw: this.chassis.yaw, pitch: 0 };
    hull.velocity = { ...velocity, y: hull.velocity.y };

    this.parked = !driver && !this.chassis.leftSpeed && !this.chassis.rightSpeed;
    if (driver) {
      this.turret.aimAt(driver.rotation);
      driver.actionBar(input ? this.dashboard() : "当前游戏版本缺少驾驶输入");
    }
    updateModel(hull, this.chassis, this.turret, this.cannon.recoil);
  }

  dashboard() {
    const left = Math.round(this.chassis.leftSpeed * 20);
    const right = Math.round(this.chassis.rightSpeed * 20);
    const seconds = (this.cannon.ticksLeft / 20).toFixed(1);
    const status = this.cannon.ready ? "主炮就绪" : `装填 · ${seconds}s`;
    return `${status}   左 ${left}   右 ${right}`;
  }
}

const tanks = new Map<string, Tank>();

export const tank = defineEntity({
  id: "tank",
  health: 180,
  knockbackResistance: 1,
  size: { width: 3, height: 2.15 },
  // 只借用原生座位，关闭跟随玩家视角转向的默认驾驶逻辑。
  rideable: { seat: [0, 2.18, 0], control: false },
  client: model,
  actions: { idle: { play: "drive" } },
  on: {
    load(hull, resources) {
      const vehicle = new Tank(hull.rotation.yaw);
      tanks.set(hull.id, vehicle);
      resources.own(() => {
        tanks.delete(hull.id);
      });
      resources.interval(() => {
        if (hull.isAlive) vehicle.tick(hull);
      }, 1);
    },
  },
});

export const key = defineItem({
  id: "tank_key",
  displayName: "霜牙 · 战车钥匙",
  texture: "textures/item/tank_key",
  maxStackSize: 1,
  cooldown: 6,
  onUse(_item, player) {
    const hull = player.vehicle;
    if (!hull) return deploy(player);

    const vehicle = tanks.get(hull.id);
    if (!vehicle || hull.passengers[0]?.id !== player.id) return;
    vehicle.cannon.fire(hull, player, vehicle.turret.direction());
  },
});

function deploy(player: Player) {
  const { dimension, viewDirection } = player;
  const forward = vec.normalize(vec.of(viewDirection.x, 0, viewDirection.z));
  if (!vec.length(forward) || dimension.raycastBlock(player.eyePosition, forward, 5)) {
    return player.sendMessage("请面向开阔平地。");
  }

  const ahead = vec.add(player.position, vec.scale(forward, 4));
  const above = vec.add(ahead, vec.of(0, 2, 0));
  const ground = dimension.raycastBlock(above, vec.of(0, -1, 0), 4);
  if (!ground) return player.sendMessage("前方没有落脚点。");

  const hull = dimension.spawnEntity("frostfang:tank", ground.position);
  hull.rotation = { yaw: player.rotation.yaw, pitch: 0 };
  if (!player.ride(hull)) player.sendMessage("对战车使用交互键上车。");
}
