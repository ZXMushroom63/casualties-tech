// DATAMINED GRAVITY VEC: Physics2D.gravity = (0.0f, -55.0f)
class Vector2 {
    constructor(x, y) {
        this.x = x;
        this.y = y;
    }
    copy() {
        return new Vector2(this.x, this.y);
    }
    add(other) {
        return new Vector2(this.x + other.x, this.y + other.y);
    }
    assign(other) {
        this.x = other.x;
        this.y = other.y;
    }
    subtract(other) {
        return new Vector2(this.x - other.x, this.y - other.y);
    }
    scale(k) {
        return new Vector2(this.x * k, this.y * k);
    }
    lengthSqr() {
        return (this.x ** 2) + (this.y ** 2);
    }
    length() {
        return Math.sqrt(this.lengthSqr());
    }
    normalise() {
        const len = this.length();
        if (len === 0) {
            return new Vector2(0.0, 0.0);
        }
        return new Vector2(this.x / len, this.y / len);
    }
}
function lerp(a, b, k) {
    return (b - a) * k + a;
}
function clamp(x, min, max) {
    return Math.min(max, Math.max(min, x));
}
function clamp01(x) {
    return Math.min(1, Math.max(0, x));
}
function simulate(params) {
    const sim = Object.assign({
        GravityVec: new Vector2(0.0, -55.0), //can be affected by turbulent crystal. in u/s^2 (accel)
        ThrowForce: 1.0, //0.0 - 1.0. based on how long the throw keybind is held down
        StrengthSkillLevel: 9,
        BaseJumpSpeed: 26, //body.jumpSpeed seems to be 26 base, 31.2 for neural booster x1, 37.44 for x2. seems to be 1.2x per neural booster use
        NeuralBooster: 0,
        TurbulentCrystal: 0,
        Encumberance: 0.0,
        LegSpeedMult: 0.97, //0.0 - 1.0. worsens the more injured you are, very complex to simulate so it will be hardcoded. also contains stimulant boosts, etc
        ItemWeight: 12, //item weight in in-game 'u'
    }, params || {});

    const jumpSpeed = () => sim.BaseJumpSpeed * Math.pow(1.2, sim.NeuralBooster);
    // INFERRED FORMULA

    const actualJumpSpeed = () => sim.LegSpeedMult * (1 - Math.pow(clamp01(sim.Encumberance), 2)) * jumpSpeed() * 1.0; // assuming no liquid slip
    // REFERENCE: public float actualJumpSpeed => legSpeedMult * jumpSpeed * Mathf.Clamp01(1.45f - liquidSlipTime);

    const STRFrom10 = () => Math.max(0, sim.StrengthSkillLevel - 10);
    const itemThrowVec = (new Vector2(0.0, 1.0));

    const ThrowVelocity = (weight, force) => itemThrowVec.normalise().scale(
        actualJumpSpeed() * 2.5
        * (1.0 + STRFrom10() * 0.1)
        * (force /
            clamp(
                lerp(weight, 1, 0.6),
                0.8,
                3
            )
        )
    );
    // REFERENCE (rb.velocity discarded as it is subtracted back out later in the source code):
    // public UnityEngine.Vector2 ThrowVelocity(Item item, float force)
    // {
    //     return (targetLookPos - item.transform.position).normalized * actualJumpSpeed * 2.5f * (1f + skills.STRFrom10 * 0.1f) * (force / UnityEngine.Mathf.Clamp(UnityEngine.Mathf.Lerp(item.totalWeight, 1f, 0.6f), 0.8f, 3f)) + (UnityEngine.Vector3)rb.velocity;
    // }

    let rbVelocity = new Vector2(0.0, 0.0); //in u/s (vel)
    let rbPosition = new Vector2(0.0, 0.0); //in u (pos)

    let jbVelocity = new Vector2(0.0, 0.0); //in u/s (vel)
    let jbPosition = new Vector2(0.0, 0.0); //in u (pos)

    const ApplyThrow = (vel) => {
        if (sim.ItemWeight <= 0) {
            return;
        }
        const force = clamp01(sim.ThrowForce);
        const vector = ThrowVelocity(sim.ItemWeight, force);
        const vector2 = vector.scale(-1);
        vel.assign(vel.add(vector2.scale(0.25 * sim.ItemWeight)));
    }
    // REFERENCE:
    // public void ThrowItem(float force = 1f)
    // {
    //     Item item = GetItem(handSlot);
    //     if ((bool)item)
    //     {
    //         force = UnityEngine.Mathf.Clamp01(force);
    //         UnityEngine.Vector2 vector = ThrowVelocity(item, force);
    //         UnityEngine.Vector2 vector2 = rb.velocity - vector;
    //         rb.velocity += vector2 * 0.25f * item.totalWeight;
    //         // ...
    //     }
    // }

    ApplyThrow(jbVelocity);
    jbVelocity = jbVelocity.scale(-1).add(new Vector2(0, actualJumpSpeed() * Math.pow(1.44, sim.TurbulentCrystal)));

    // And finally, the simulation. using a 60fps sim to try to account for some floating point errors
    const DELTATIME = 1/60;
    let time = 0;
    let frame = 0;
    const FRAMES = [];
    let threwItem = sim.ItemWeight <= 0;
    const LETHAL_Y_THRESH = Math.max(actualJumpSpeed() * 2.0, jumpSpeed() * 1.5);
    const LIMIT = 60; //60 second fall should be a good enough limit
    let maxJumpbugHeight = 0;
    
    while (time <= LIMIT) {
        jbVelocity = jbVelocity.add(sim.GravityVec.scale(DELTATIME));
        jbPosition = jbPosition.add(jbVelocity.scale(DELTATIME));
        maxJumpbugHeight = Math.max(jbPosition.y, maxJumpbugHeight);
        time += DELTATIME;
        frame++;
    }
    time = 0;
    frame = 0;
    while (time <= LIMIT) {
        FRAMES.push({
            time: time,
            frame: frame,
            position: rbPosition.copy(),
            velocity: rbVelocity.copy(),
            threwItem: threwItem
        });

        //unity does velocity first, position second
        rbVelocity = rbVelocity.add(sim.GravityVec.scale(DELTATIME));

        if (rbVelocity.y < (0.0 - LETHAL_Y_THRESH)) { //REFERENCE: if (lastTimeStepVelocity.y < 0f - Mathf.Max(actualJumpSpeed * 2f, jumpSpeed * 1.5f))
            if (threwItem) {
                // our fall can no longer be broken. this is the maximum distance
                break;
            } else {
                threwItem = true;
                ApplyThrow(rbVelocity);
            }
        }
        
        rbPosition = rbPosition.add(rbVelocity.scale(DELTATIME));

        time += DELTATIME;
        frame++;
    }

    
    console.log(`Maximum fall distance is: ${Math.abs(rbPosition.y)}`);
    const out = {frames: FRAMES, rbPosition: rbPosition, fallTime: time, maxJumpbugHeight: maxJumpbugHeight};
    console.log(sim, out);
    return out;
}