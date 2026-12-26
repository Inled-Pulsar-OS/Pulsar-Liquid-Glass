import {Actor} from './base.js';

export class Switch extends Actor {
    constructor(state) {
        super();
        this.state = state;
    }
}
