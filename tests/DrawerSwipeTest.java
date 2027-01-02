package com.memento.notes;

public final class DrawerSwipeTest {
    private static void expect(int mode,float dx,float dy,int expected) {
        int actual=DrawerSwipe.classify(mode,dx,dy);
        if(actual!=expected)throw new AssertionError(mode+" "+dx+" "+dy+": "+actual+" != "+expected);
    }
    public static void main(String[] args) {
        expect(DrawerSwipe.OPEN,44,0,DrawerSwipe.OPEN);
        expect(DrawerSwipe.CLOSE,-60,8,DrawerSwipe.CLOSE);
        expect(DrawerSwipe.OPEN,-30,0,DrawerSwipe.CANCEL);
        expect(DrawerSwipe.CLOSE,30,0,DrawerSwipe.CANCEL);
        expect(DrawerSwipe.OPEN,8,30,DrawerSwipe.CANCEL);
        expect(DrawerSwipe.OPEN,50,52,DrawerSwipe.CANCEL);
        expect(DrawerSwipe.OPEN,25,4,DrawerSwipe.WAIT);
        expect(DrawerSwipe.OPEN,50,33,DrawerSwipe.WAIT);
        expect(DrawerSwipe.OFF,80,0,DrawerSwipe.CANCEL);
        System.out.println("PASS Android swipe direction lock and threshold");
    }
}
