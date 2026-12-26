package com.memento.notes;

/** Direction lock for the folders drawer. Distances are in density-independent pixels. */
final class DrawerSwipe {
    static final int OFF=0, OPEN=1, CLOSE=2, CANCEL=-1, WAIT=0;
    private DrawerSwipe() {}
    static int classify(int mode,float dx,float dy) {
        if(mode!=OPEN&&mode!=CLOSE)return CANCEL;
        float horizontal=Math.abs(dx),vertical=Math.abs(dy),directed=mode==OPEN?dx:-dx;
        // Once the movement is clearly vertical or opposite, leave it to the original view.
        if((vertical>18f&&vertical>=horizontal*.9f)||directed< -18f)return CANCEL;
        if(directed>=44f&&horizontal>vertical*1.6f)return mode;
        return WAIT;
    }
}
