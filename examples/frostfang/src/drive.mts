import type { Rotation, Vector3 } from "@dec-development/rimeweave/runtime";

// 每次更新对应一个游戏刻。距离用格，朝向用度，三角函数用弧度。
const radians = Math.PI / 180;
const trackSpacing = 2.5;
const wheelRadius = 6 / 16;
const topSpeed = 0.32;
const acceleration = 0.026;

function wrapDegrees(angle: number) {
  return angle - 360 * Math.floor((angle + 180) / 360);
}

function approach(current: number, target: number, step: number) {
  const change = Math.max(-step, Math.min(step, target - current));
  return current + change;
}

export class Chassis {
  yaw: number;
  leftSpeed = 0;
  rightSpeed = 0;
  leftWheel = 0;
  rightWheel = 0;

  constructor(yaw = 0) {
    this.yaw = wrapDegrees(yaw);
  }

  drive(forward: number, right: number) {
    // 右转时左履带加速、右履带减速。斜向输入也不能超过单侧极速。
    const scale = topSpeed / Math.max(1, Math.abs(forward) + Math.abs(right));
    const leftTarget = (forward + right) * scale;
    const rightTarget = (forward - right) * scale;

    this.leftSpeed = approach(this.leftSpeed, leftTarget, acceleration);
    this.rightSpeed = approach(this.rightSpeed, rightTarget, acceleration);

    // 两侧等速就直行，等速反向就原地转弯。
    const speed = (this.leftSpeed + this.rightSpeed) / 2;
    const turn = (this.leftSpeed - this.rightSpeed) / trackSpacing;

    // 用转弯中点的朝向近似这一刻走过的圆弧。
    const heading = this.yaw * radians + turn / 2;
    this.yaw = wrapDegrees(this.yaw + turn / radians);
    this.leftWheel = wrapDegrees(this.leftWheel + this.leftSpeed / wheelRadius / radians);
    this.rightWheel = wrapDegrees(this.rightWheel + this.rightSpeed / wheelRadius / radians);

    return { x: -Math.sin(heading) * speed, z: Math.cos(heading) * speed };
  }
}

// 炮塔记住的是世界朝向。底盘在原地转动时，炮口仍能指向同一个目标。
export class Turret {
  yaw: number;
  pitch = 0;

  constructor(yaw = 0) {
    this.yaw = wrapDegrees(yaw);
  }

  aimAt(view: Rotation) {
    // 从 179° 转到 -179° 只需要转 2°。
    const yawError = wrapDegrees(view.yaw - this.yaw);
    const pitchTarget = Math.max(-32, Math.min(10, view.pitch));
    this.yaw = wrapDegrees(this.yaw + approach(0, yawError, 6));
    this.pitch = approach(this.pitch, pitchTarget, 3);
  }

  direction(): Vector3 {
    const yaw = this.yaw * radians;
    const pitch = this.pitch * radians;
    return {
      x: -Math.sin(yaw) * Math.cos(pitch),
      y: -Math.sin(pitch),
      z: Math.cos(yaw) * Math.cos(pitch),
    };
  }
}
