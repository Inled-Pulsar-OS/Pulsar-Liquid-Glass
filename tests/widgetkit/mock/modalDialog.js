import {Actor, dialogs} from './base.js';

export class ModalDialog extends Actor {
    constructor(props) {
        super(props);
        this.contentLayout = new Actor();
        this.buttons = [];
        this.opened = false;
        dialogs.push(this);
    }

    setButtons(list) {
        this.buttons = list;
    }

    open() {
        this.opened = true;
    }

    close() {
        if (!this.opened)
            return;
        this.opened = false;
        this.emit('closed');
    }
}
