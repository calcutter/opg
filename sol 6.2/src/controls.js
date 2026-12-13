const MIN_STICK = .14;
const GAME_KEYS = ['KeyW','KeyA','KeyS','KeyD','ArrowUp','ArrowDown','ArrowLeft','ArrowRight',
  'Digit1','Digit2','Digit3','Space','KeyQ'];

export class Controls {
  constructor(frame, game, touch, onPause) {
    this.frame = frame;
    this.touch = touch;
    this.enabled = false;
    this.keys = new Set();
    this.mouse = { x: 0, y: 0, active: false, attack: false };
    this.aimAngle = 0;
    this.move = this.addStick(document.querySelector('#move-pad'));
    this.aim = this.addStick(document.querySelector('#aim-pad'));

    window.addEventListener('keydown', event => {
      if (event.code === 'Escape' && !event.repeat) {
        onPause();
        return;
      }
      if (!this.enabled || !GAME_KEYS.includes(event.code) || event.target.closest?.('input,select,button')) return;
      event.preventDefault();
      this.keys.add(event.code);
      if (!event.repeat) {
        const command = { Digit1:'shovel', Digit2:'handgun', Digit3:'shotgun', KeyQ:'next' }[event.code];
        if (command) this.switchWeapon = command;
      }
    });
    window.addEventListener('keyup', event => this.keys.delete(event.code));
    window.addEventListener('blur', () => this.reset());
    frame.addEventListener('pointermove', event => {
      if (event.pointerType === 'mouse' && this.enabled) this.setMouse(event);
    });
    game.addEventListener('pointerdown', event => {
      if (!this.enabled || event.pointerType !== 'mouse' || event.button !== 0) return;
      this.setMouse(event);
      this.mouse.attack = true;
    });
    window.addEventListener('pointerup', event => {
      if (event.pointerType === 'mouse' && event.button === 0) this.mouse.attack = false;
    });
    frame.addEventListener('pointerleave', () => { this.mouse.attack = false; });
    game.addEventListener('contextmenu', event => event.preventDefault());
    game.addEventListener('wheel', event => {
      if (!this.enabled || !event.deltaY) return;
      event.preventDefault();
      this.switchWeapon = 'next';
    }, { passive:false });
  }

  setMouse(event) {
    const rect = this.frame.getBoundingClientRect();
    this.mouse.x = (event.clientX - rect.left) * 1440 / rect.width;
    this.mouse.y = (event.clientY - rect.top) * 900 / rect.height;
    this.mouse.active = true;
  }

  addStick(element) {
    const stick = { pointer: null, x: 0, y: 0, element, knob: element.querySelector('.stick') };
    const move = event => {
      const rect = element.getBoundingClientRect();
      const range = rect.width * .36;
      if (!range) return;
      const x = (event.clientX - rect.left - rect.width / 2) / range;
      const y = (event.clientY - rect.top - rect.height / 2) / range;
      const length = Math.max(1, Math.hypot(x, y));
      stick.x = x / length;
      stick.y = y / length;
      stick.knob.style.transform = `translate(${stick.x * range}px,${stick.y * range}px)`;
    };
    element.addEventListener('pointerdown', event => {
      if (stick.pointer !== null || !this.enabled) return;
      event.preventDefault();
      stick.pointer = event.pointerId;
      element.setPointerCapture(event.pointerId);
      element.classList.add('active');
      move(event);
    });
    element.addEventListener('pointermove', event => {
      if (event.pointerId === stick.pointer) move(event);
    });
    for (const type of ['pointerup','pointercancel','lostpointercapture']) {
      element.addEventListener(type, event => {
        if (event.pointerId === stick.pointer) this.releaseStick(stick);
      });
    }
    return stick;
  }

  releaseStick(stick) {
    const pointer = stick.pointer;
    stick.pointer = null;
    if (pointer !== null && stick.element.hasPointerCapture(pointer)) stick.element.releasePointerCapture(pointer);
    stick.x = 0;
    stick.y = 0;
    stick.knob.style.transform = '';
    stick.element.classList.remove('active');
  }

  reset() {
    this.keys.clear();
    this.mouse.attack = false;
    this.mouse.active = false;
    this.switchWeapon = null;
    this.releaseStick(this.move);
    this.releaseStick(this.aim);
  }

  read(player, camera) {
    const down = (...codes) => codes.some(code => this.keys.has(code));
    const keyboardX = Number(down('KeyD','ArrowRight')) - Number(down('KeyA','ArrowLeft'));
    const keyboardY = Number(down('KeyS','ArrowDown')) - Number(down('KeyW','ArrowUp'));
    const fingerMoving = Math.hypot(this.move.x, this.move.y) > MIN_STICK;
    const moveX = fingerMoving ? this.move.x : keyboardX;
    const moveY = fingerMoving ? this.move.y : keyboardY;
    const length = Math.max(1, Math.hypot(moveX, moveY));
    const aiming = Math.hypot(this.aim.x, this.aim.y) > MIN_STICK;
    if (aiming) this.aimAngle = Math.atan2(this.aim.y, this.aim.x);
    else if (this.mouse.active) {
      this.aimAngle = Math.atan2(this.mouse.y + camera.scrollY - player.y, this.mouse.x + camera.scrollX - player.x);
    } else if (this.touch && fingerMoving) this.aimAngle = Math.atan2(moveY, moveX);
    const command = this.switchWeapon;
    this.switchWeapon = null;
    return {
      moveX: moveX / length,
      moveY: moveY / length,
      aimAngle: this.aimAngle,
      attack: aiming || this.mouse.attack || down('Space'),
      switchWeapon: command
    };
  }
}
