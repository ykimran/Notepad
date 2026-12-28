package com.memento.notes

import android.animation.ValueAnimator
import android.view.animation.DecelerateInterpolator
import android.view.View
import android.widget.FrameLayout
import androidx.compose.animation.AnimatedVisibility
import androidx.compose.animation.fadeIn
import androidx.compose.animation.fadeOut
import androidx.compose.animation.core.tween
import androidx.compose.animation.core.Animatable
import androidx.compose.animation.core.CubicBezierEasing
import androidx.compose.animation.core.LinearEasing
import androidx.compose.animation.core.animateFloat
import androidx.compose.animation.core.animateFloatAsState
import androidx.compose.animation.core.snap
import androidx.compose.animation.core.spring
import androidx.compose.animation.core.infiniteRepeatable
import androidx.compose.animation.core.rememberInfiniteTransition
import androidx.compose.foundation.Canvas
import androidx.compose.foundation.gestures.detectHorizontalDragGestures
import androidx.compose.ui.input.pointer.pointerInput
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.input.nestedscroll.NestedScrollConnection
import androidx.compose.ui.input.nestedscroll.NestedScrollSource
import androidx.compose.ui.input.nestedscroll.nestedScroll
import androidx.compose.ui.unit.Velocity
import androidx.compose.ui.graphics.StrokeCap
import androidx.compose.ui.graphics.drawscope.Stroke
import androidx.compose.foundation.interaction.MutableInteractionSource
import androidx.compose.foundation.interaction.collectIsPressedAsState
import androidx.compose.foundation.horizontalScroll
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.verticalScroll
import androidx.compose.ui.graphics.graphicsLayer
import androidx.compose.ui.graphics.TransformOrigin
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.platform.LocalContext
import android.widget.Toast
import androidx.compose.foundation.Image
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.combinedClickable
import androidx.compose.foundation.ExperimentalFoundationApi
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.lazy.LazyListState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.BasicTextField
import androidx.compose.foundation.text.BasicText
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.draw.clipToBounds
import androidx.compose.ui.draw.shadow
import androidx.compose.ui.geometry.Rect
import androidx.compose.ui.layout.boundsInRoot
import androidx.compose.ui.layout.onGloballyPositioned
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.ColorFilter
import androidx.compose.ui.res.painterResource
import androidx.compose.ui.graphics.SolidColor
import androidx.compose.ui.platform.ComposeView
import androidx.compose.ui.platform.ViewCompositionStrategy
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.TextStyle
import androidx.compose.ui.text.font.Font
import androidx.compose.ui.text.font.FontFamily
import androidx.compose.ui.text.font.FontStyle
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.unit.Density
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import org.json.JSONObject
import kotlinx.coroutines.coroutineScope
import kotlinx.coroutines.launch

/**
 * Incremental native Android migration. The existing WebView remains the canonical
 * notebook/auth/editor until visual and data-parity checks pass. Only the text-only
 * mobile list uses Compose, built using the original CSS tokens and layout.
 */
class MainActivity : NotesHostActivity() {
    private var listView: ComposeView? = null
    private var model by mutableStateOf<NativeListModel?>(null)
    private var listSession by mutableStateOf(0)
    private val listScrollStates = LinkedHashMap<String, LazyListState>()
    private fun scrollState(scope: String): LazyListState {
        val scroll = listScrollStates.getOrPut(scope) { LazyListState() }
        if(listScrollStates.size > 80) listScrollStates.remove(listScrollStates.keys.first())
        return scroll
    }
    private var drawerLayer = false
    private var menu by mutableStateOf<NativeMenuModel?>(null)
    private var menuDismissRequested by mutableStateOf(false)
    private fun finishMenu(index: Int) {
        val current = menu ?: return
        menu = null
        menuDismissRequested = false
        setNativeMenuBarScrim(0f)
        web.evaluateJavascript("window.mementoNativeMenuAction?.(${current.token},$index)", null)
    }
    override fun onNativeMenu(payload: String) {
        val parsed = runCatching { NativeMenuModel.parse(JSONObject(payload)) }.getOrNull() ?: return
        if(listView?.visibility != View.VISIBLE) {
            web.evaluateJavascript("window.mementoNativeMenuAction?.(${parsed.token},-1)", null)
            return
        }
        menuDismissRequested = false
        menu = parsed
    }
    override fun onNativeMenuDismissed() { menuDismissRequested = true }
    override fun drawerSwipeAllowed(): Boolean = menu == null

    override fun onNativeList(payload: String) {
        if (!BuildConfig.NATIVE_LIST_PREVIEW) return
        val next = runCatching { NativeListModel.parse(JSONObject(payload)) }.getOrElse {
            onNativeListHidden(); return
        }
        if (model != next.copy(transition="")) model = next.copy(transition="")
        val target = listView ?: ComposeView(this).also { view ->
            view.setViewCompositionStrategy(ViewCompositionStrategy.DisposeOnViewTreeLifecycleDestroyed)
            view.setContent {
                model?.let { current ->
                    val baseDensity=LocalDensity.current
                    CompositionLocalProvider(LocalNotebookFont provides notebookFont(current.font),LocalDensity provides Density(baseDensity.density*current.zoom,baseDensity.fontScale)) {
                    Box(Modifier.fillMaxSize()) {
                        key(listSession, current.scrollScope) { NativeNoteList(current, menu?.anchor, scrollState(current.scrollScope), ::action) }
                        menu?.let { NativeMenuOverlay(it, current, menuDismissRequested, ::setNativeMenuBarScrim, ::finishMenu) }
                    }
                    }
                }
            }
            root.addView(view, FrameLayout.LayoutParams(-1, -1))
            listView = view
        }
        val wasVisible = target.visibility == View.VISIBLE && target.isLaidOut
        target.visibility = View.VISIBLE
        if(!wasVisible && next.transition in listOf("forward","back") && ValueAnimator.areAnimatorsEnabled()){
            target.animate().cancel()
            target.translationX = resources.displayMetrics.density * if(next.transition=="forward") 14f else -14f
            target.alpha = 1f
            target.animate().translationX(0f).setDuration(180L).setInterpolator(DecelerateInterpolator(1.6f)).start()
        }else if(!wasVisible){
            target.animate().cancel();target.translationX=0f;target.alpha=1f
        }
        // The same ComposeView stays mounted and stationary during both drawer animations.
        // Move only the layer ordering; the transparent WebView paints the drawer and scrim.
        if(next.underDrawer != drawerLayer || !wasVisible){
            drawerLayer=next.underDrawer
            if(drawerLayer){target.animate().cancel();target.translationX=0f;target.alpha=1f;target.clearFocus();web.bringToFront();web.requestFocus()}
            else target.bringToFront()
        }
        target.importantForAccessibility=if(drawerLayer)View.IMPORTANT_FOR_ACCESSIBILITY_NO_HIDE_DESCENDANTS else View.IMPORTANT_FOR_ACCESSIBILITY_AUTO
        web.importantForAccessibility=if(drawerLayer)View.IMPORTANT_FOR_ACCESSIBILITY_AUTO else View.IMPORTANT_FOR_ACCESSIBILITY_NO_HIDE_DESCENDANTS
    }

    override fun onNativeListHidden() {
        menu = null
        menuDismissRequested = false
        setNativeMenuBarScrim(0f)
        drawerLayer=false
        // A fresh list session must read the canonical query after navigation,
        // even if it returns to the same folder. Drop stale search focus/state.
        if (listView?.visibility == View.VISIBLE) listSession++
        model = null
        listView?.let { it.animate().cancel();it.translationX=0f;it.alpha=1f;it.visibility=View.GONE }
        web?.importantForAccessibility = View.IMPORTANT_FOR_ACCESSIBILITY_AUTO
    }

    private fun action(name: String, id: String = "", rev: String = "", anchorTop: Float? = null) {
        val args = listOf(name, id, rev).joinToString(",") { JSONObject.quote(it) }
        web.evaluateJavascript("window.mementoNativeListAction?.($args,${anchorTop?.takeIf{it.isFinite()} ?: "null"})", null)
    }

    override fun onDestroy() {
        listView?.disposeComposition()
        listView = null
        super.onDestroy()
    }
}

private data class NoteRow(val id: String, val rev: String, val title: String, val summary: String,
                           val pinned: Boolean, val locked: Boolean, val chosen: Boolean, val hasImage: Boolean)
private data class NativeListModel(val folder: String,val heading: String,val search: String,val scrollScope: String,
                                   val rows: List<NoteRow>, val bg: Color,val panel: Color,val paper: Color,val ink: Color,val muted: Color,
                                   val line: Color,val accent: Color,val tint: Color,val onTint: Color,val danger: Color,
                                   val selecting: Boolean,val selectionCount: Int,val hasTrash: Boolean,val transition: String,val compact: Boolean,val font: String,val updateVersion: String,val underDrawer: Boolean,val refreshing: Boolean,val zoom: Float) {
    companion object {
        fun parse(o: JSONObject): NativeListModel {
            val palette = o.getJSONObject("palette")
            fun color(name: String): Color {
                val raw=palette.getString(name)
                val hex=if(raw.length==4&&raw.startsWith("#"))"#"+raw.drop(1).map{ "$it$it" }.joinToString("") else raw
                return Color(android.graphics.Color.parseColor(hex))
            }
            val rows=o.getJSONArray("rows")
            return NativeListModel(o.getString("folder"),o.getString("heading"),o.getString("search"),o.optString("scrollScope",o.getString("folder")),
                (0 until rows.length()).map { i -> rows.getJSONObject(i).let {
                    NoteRow(it.getString("id"),it.getString("rev"),it.getString("title"),it.getString("summary"),
                        it.getBoolean("pinned"),it.getBoolean("locked"),it.optBoolean("chosen"),it.optBoolean("hasImage"))
                } },color("bg"),color("panel"),color("paper"),color("ink"),color("muted"),color("line"),color("accent"),color("tint"),color("on-tint"),color("danger"),o.optBoolean("selecting"),o.optInt("selectionCount"),o.optBoolean("hasTrash"),o.optString("transition"),o.optString("density")=="compact",o.optString("font","system"),o.optString("updateVersion"),o.optBoolean("underDrawer"),o.optBoolean("refreshing"),o.optDouble("zoom",1.0).toFloat().coerceIn(.85f,1.25f))
        }
    }
}
// Use the same packaged font files for Compose and the shared WebView editor.
private val LocalNotebookFont=compositionLocalOf<FontFamily> { FontFamily.Default }
@Composable private fun notebookFont(id:String):FontFamily {
    val assets=LocalContext.current.assets
    return remember(id,assets) {
        if(id !in setOf("roboto","lora","dm-mono","google-sans","google-sans-code","jetbrains-mono","geist")) FontFamily.Default
        else runCatching {
            val faces=mutableListOf(
                Font(path="fonts/$id-regular.ttf",assetManager=assets,weight=FontWeight.Normal),
                Font(path="fonts/$id-italic.ttf",assetManager=assets,weight=FontWeight.Normal,style=FontStyle.Italic)
            )
            if(id!="dm-mono"){
                faces.add(Font(path="fonts/$id-bold.ttf",assetManager=assets,weight=FontWeight.Bold))
                faces.add(Font(path="fonts/$id-bold-italic.ttf",assetManager=assets,weight=FontWeight.Bold,style=FontStyle.Italic))
            }
            FontFamily(faces)
        }.getOrDefault(FontFamily.Default)
    }
}
@Composable private fun Label(text: String,color: Color,size: Int,modifier: Modifier=Modifier,
                              weight: FontWeight=FontWeight.Normal, maxLines: Int=1) {
    BasicText(text,modifier,style=TextStyle(fontFamily=LocalNotebookFont.current,color=color,fontSize=size.sp,fontWeight=weight),maxLines=maxLines,overflow=TextOverflow.Ellipsis)
}
@Composable private fun NotebookIcon(name: String,color: Color,modifier: Modifier=Modifier.size(24.dp)) {
    val resource=when(name) {
        "search"->R.drawable.lucide_search
        "chevron"->R.drawable.lucide_chevron
        "sidebar"->R.drawable.sidebar_show
        "more"->R.drawable.lucide_more
        "lock"->R.drawable.lucide_lock
        "pin"->R.drawable.lucide_pin
        "notes"->R.drawable.lucide_notes
        "image"->R.drawable.lucide_image
        "select"->R.drawable.lucide_select
        "square"->R.drawable.lucide_square
        "check"->R.drawable.lucide_check
        "move"->R.drawable.lucide_move
        "restore"->R.drawable.lucide_restore
        "trash"->R.drawable.lucide_trash
        "close"->R.drawable.lucide_close
        "plus"->R.drawable.lucide_plus
        "pin-off"->R.drawable.lucide_pin_off
        "unlock"->R.drawable.lucide_unlock
        "copy"->R.drawable.lucide_copy
        "download"->R.drawable.lucide_download
        "clock"->R.drawable.lucide_clock
        "arrow-down-a-z"->R.drawable.lucide_arrow_down_a_z
        "pencil"->R.drawable.lucide_pencil
        "folder"->R.drawable.lucide_folder
        else->R.drawable.lucide_edit
    }
    Image(painterResource(resource),contentDescription=null,modifier=modifier,colorFilter=ColorFilter.tint(color))
}
@Composable private fun ListAction(name:String,label:String,color:Color,enabled:Boolean=true,modifier:Modifier=Modifier,action:()->Unit){
    Box(modifier.size(42.dp).clip(RoundedCornerShape(12.dp)).semantics { contentDescription=label }
        .clickable(enabled=enabled,role=Role.Button,onClick=action),contentAlignment=Alignment.Center){
        NotebookIcon(name,if(enabled)color else color.copy(alpha=.4f))
    }
}
@OptIn(ExperimentalFoundationApi::class)
@Composable private fun NativeNoteList(model: NativeListModel, focused: MenuAnchor?, scroll: LazyListState, action: (String,String,String,Float?)->Unit) {
    var search by remember(model.folder) { mutableStateOf(model.search) }
    // A drawer round trip keeps scroll/focus state; an explicit folder selection can reset the query.
    LaunchedEffect(model.underDrawer){if(!model.underDrawer&&search!=model.search)search=model.search}
    val trash=model.folder=="trash"
    val moreBounds=remember{arrayOfNulls<Rect>(1)}
    val density=LocalDensity.current
    val threshold=with(density){76.dp.toPx()}
    var pull by remember(model.folder){mutableFloatStateOf(0f)}
    val pullAllowed by rememberUpdatedState(!model.selecting&&!model.underDrawer&&focused==null&&!model.refreshing)
    val sendAction by rememberUpdatedState(action)
    // Consume only unhandled downward drag at the top. LazyColumn retains its
    // ordinary scroll gestures; horizontal drawer swipes remain separate.
    val refreshConnection=remember(scroll,threshold){
        object:NestedScrollConnection{
            override fun onPreScroll(available:Offset,source:NestedScrollSource):Offset{
                if(!pullAllowed){pull=0f;return Offset.Zero}
                if(source!=NestedScrollSource.UserInput||available.y>=0f||pull<=0f)return Offset.Zero
                val consumed=available.y.coerceAtLeast(-pull)
                pull+=consumed
                return Offset(0f,consumed)
            }
            override fun onPostScroll(consumed:Offset,available:Offset,source:NestedScrollSource):Offset{
                if(!pullAllowed||source!=NestedScrollSource.UserInput||available.y<=0f||scroll.canScrollBackward)return Offset.Zero
                pull=(pull+available.y).coerceAtMost(threshold*1.5f)
                return Offset(0f,available.y)
            }
            override suspend fun onPreFling(available:Velocity):Velocity{
                val distance=pull;pull=0f
                if(pullAllowed&&distance>=threshold)sendAction("syncPull","","",null)
                return if(distance>0f)Velocity(0f,available.y) else Velocity.Zero
            }
        }
    }
    LaunchedEffect(pullAllowed){if(!pullAllowed)pull=0f}
    // Match the editor's resisted pull and spring return without relaying out the list.
    val restingGap=with(density){48.dp.toPx()}
    val indicatorHeight=with(density){42.dp.toPx()}
    val listTarget=if(pull>0f)pull*.65f else if(model.refreshing)restingGap else 0f
    val listOffset by animateFloatAsState(targetValue=listTarget,
        animationSpec=if(pull>0f||!ValueAnimator.areAnimatorsEnabled())snap() else spring(dampingRatio=.8f,stiffness=500f),label="note pull return")
    val displacedList=Modifier.graphicsLayer{translationY=listOffset.coerceAtLeast(0f)}
    val counts=remember(model.rows){model.rows.groupingBy{it.id}.eachCount()}
    val groups=remember(model.rows,trash){if(trash) listOf("Trash" to model.rows) else
        listOf("Pinned" to model.rows.filter { it.pinned }, "Notes" to model.rows.filterNot { it.pinned })}
    Box(Modifier.fillMaxSize().background(model.panel)) {
    Column(Modifier.fillMaxSize().padding(start=16.dp,end=16.dp,top=9.dp)) {
        BoxWithConstraints(Modifier.height(42.dp).fillMaxWidth()){
        val centeredWidth=(maxWidth-(if(model.selecting||trash)252.dp else 168.dp)).coerceAtLeast(24.dp)
        BasicText(if(model.selecting) model.selectionCount.toString()+" selected" else model.rows.size.toString()+if(model.rows.size==1)" note" else " notes",
            Modifier.align(Alignment.Center).widthIn(max=centeredWidth),
            style=TextStyle(fontFamily=LocalNotebookFont.current,color=if(model.selecting)model.ink else model.muted,fontSize=if(model.selecting)15.sp else 13.sp,
                fontWeight=if(model.selecting)FontWeight.SemiBold else FontWeight.Medium,textAlign=TextAlign.Center),
            maxLines=1,overflow=TextOverflow.Ellipsis)
        Row(Modifier.fillMaxSize(),verticalAlignment=Alignment.CenterVertically) {
            Box(Modifier.size(width=48.dp,height=42.dp).clip(RoundedCornerShape(12.dp))
                .semantics { contentDescription=if(model.selecting)"Cancel selection" else "Show folders" }
                .clickable(role=Role.Button){action("folders","","",null)},contentAlignment=Alignment.Center) {
                NotebookIcon(if(model.selecting)"close" else "sidebar",model.accent,Modifier.size(if(model.selecting)28.dp else 22.dp))
            }
            if(model.selecting){
                Spacer(Modifier.weight(1f))
                ListAction("check",if(model.rows.isNotEmpty()&&model.rows.all{it.chosen})"Deselect all notes" else "Select all notes",model.accent,model.rows.isNotEmpty()){action("selectAll","","",null)}
                ListAction(if(trash)"restore" else "move",if(trash)"Restore selected notes" else "Move selected notes",model.accent,model.selectionCount>0,modifier=Modifier.onGloballyPositioned{moreBounds[0]=it.boundsInRoot()}){action(if(trash)"bulkRestore" else "bulkMove","","",moreBounds[0]?.top)}
                ListAction("trash","Delete selected notes",model.danger,model.selectionCount>0){action("bulkDelete","","",null)}
            }else{
                Spacer(Modifier.weight(1f))
                ListAction("select","Select notes",model.accent,model.rows.isNotEmpty()){action("select","","",null)}
                if(trash)ListAction("trash","Empty trash",model.danger,model.hasTrash){action("emptyTrash","","",null)}
                ListAction("more","Folder options",model.accent,modifier=Modifier.onGloballyPositioned{moreBounds[0]=it.boundsInRoot()}){action("menu","","",moreBounds[0]?.top)}
            }
        }
        }
        BasicText(model.heading,Modifier.padding(start=5.dp,top=15.dp,bottom=20.dp),
            style=TextStyle(fontFamily=LocalNotebookFont.current,color=model.ink,fontSize=35.sp,fontWeight=FontWeight.Bold,letterSpacing=(-1.2).sp))
        Row(Modifier.fillMaxWidth().heightIn(min=44.dp).background(model.bg,RoundedCornerShape(13.dp)).border(1.dp,model.line,RoundedCornerShape(13.dp))
            .padding(horizontal=12.dp),verticalAlignment=Alignment.CenterVertically,horizontalArrangement=Arrangement.spacedBy(10.dp)) {
            NotebookIcon("search",model.muted,Modifier.size(18.dp))
            BasicTextField(search,{search=it;action("search",it,"",null)},Modifier.weight(1f),singleLine=true,
                textStyle=TextStyle(fontFamily=LocalNotebookFont.current,color=model.ink,fontSize=16.sp),cursorBrush=SolidColor(model.accent),
                decorationBox={inner->Box(Modifier.padding(vertical=10.dp)){if(search.isEmpty())Label("Search notes",model.muted,16);inner()}})
        }
        Spacer(Modifier.height(16.dp))
        Box(Modifier.weight(1f).fillMaxWidth().clipToBounds().nestedScroll(refreshConnection)){
        if(model.rows.isEmpty()){
            Column(Modifier.fillMaxSize().then(displacedList).verticalScroll(rememberScrollState()).padding(top=48.dp),horizontalAlignment=Alignment.CenterHorizontally){
                NotebookIcon("notes",model.muted,Modifier.size(32.dp));Spacer(Modifier.height(8.dp))
                Label(if(search.isNotBlank())"No matching notes" else if(trash)"No deleted notes" else "No notes yet",model.muted,16)
            }
        }else{
            LazyColumn(Modifier.fillMaxSize().then(displacedList),state=scroll,contentPadding=PaddingValues(bottom=if(model.updateVersion.isNotEmpty()&&!model.selecting)156.dp else if(model.selecting||trash)12.dp else 88.dp)) {
                groups.filter{it.second.isNotEmpty()}.forEachIndexed { i,(title,rows) ->
                    item(key="group-$title"){
                        Label(title,model.muted,13,Modifier.padding(top=if(i==0)4.dp else 16.dp,start=8.dp,bottom=8.dp),FontWeight.SemiBold)
                    }
                    items(rows,key={if(counts[it.id]==1)it.id else it.id+":"+it.rev}){row->
                        val bounds=remember { arrayOfNulls<Rect>(1) }
                        val interaction=remember { MutableInteractionSource() }
                        val pressed by interaction.collectIsPressedAsState()
                        val highlighted=pressed||(focused?.id==row.id&&focused.rev==row.rev)||(row.chosen&&model.selecting)
                        val rowHeight=if(row.summary.isEmpty()) {if(model.compact)44.dp else 48.dp} else {if(model.compact)48.dp else 60.dp}
                        Row(Modifier.fillMaxWidth().heightIn(min=rowHeight).onGloballyPositioned{bounds[0]=it.boundsInRoot()}.clip(RoundedCornerShape(12.dp)).background(if(highlighted)model.tint else Color.Transparent).padding(end=6.dp,bottom=2.dp),
                            verticalAlignment=Alignment.CenterVertically){
                            Row(Modifier.weight(1f).heightIn(min=rowHeight).clip(RoundedCornerShape(12.dp))
                                .combinedClickable(interactionSource=interaction,indication=null,onClick={action("open",row.id,row.rev,null)},onLongClick={action("actions",row.id,row.rev,bounds[0]?.top)})
                                .padding(horizontal=12.dp,vertical=if(model.compact)5.dp else 7.dp),verticalAlignment=Alignment.CenterVertically,horizontalArrangement=Arrangement.spacedBy(9.dp)){
                                if(model.selecting)NotebookIcon(if(row.chosen)"check" else "square",model.accent,Modifier.size(22.dp))
                                if(row.pinned)NotebookIcon("pin",model.accent,Modifier.size(17.dp))
                                if(row.locked)NotebookIcon("lock",model.accent,Modifier.size(17.dp))
                                Column(Modifier.weight(1f),verticalArrangement=Arrangement.spacedBy(3.dp)){
                                    Label(row.title,model.ink,16,weight=FontWeight.SemiBold)
                                    if(row.summary.isNotEmpty())Label(row.summary,model.muted,13)
                                }
                                if(row.hasImage&&!row.locked)NotebookIcon("image",model.muted,Modifier.size(18.dp).semantics { contentDescription="Contains image" })
                            }

                        }
                    }
                }
            }
        }
        if(model.refreshing||listOffset>with(density){8.dp.toPx()}){
            NativePullIndicator(model,model.refreshing,(listOffset/(threshold*.65f)).coerceIn(0f,1f),
                Modifier.align(Alignment.TopCenter).padding(top=3.dp).graphicsLayer{translationY=(listOffset-indicatorHeight).coerceAtMost(0f)})
        }
        }
    }
    val showUpdate=model.updateVersion.isNotEmpty()&&!model.selecting&&focused==null
    var displayedVersion by remember { mutableStateOf(model.updateVersion) }
    if(model.updateVersion.isNotEmpty()) SideEffect { displayedVersion=model.updateVersion }
    AnimatedVisibility(visible=showUpdate,modifier=Modifier.align(Alignment.BottomCenter),
        enter=fadeIn(tween(150)),exit=fadeOut(tween(220))){
        var swipeOffset by remember { mutableFloatStateOf(0f) }
        var dragging by remember { mutableStateOf(false) }
        var swipingAway by remember { mutableStateOf(false) }
        val scope=rememberCoroutineScope()
        val swipeThreshold=with(density){90.dp.toPx()}
        val swipeExit=with(density){600.dp.toPx()}
        val swipePosition by animateFloatAsState(
            targetValue=swipeOffset,
            animationSpec=if(dragging)snap() else if(swipingAway)tween(180) else spring(),
            label="updateSwipe"
        )
        LaunchedEffect(displayedVersion){swipeOffset=0f;dragging=false;swipingAway=false}
        Row(Modifier.padding(start=14.dp,end=14.dp,bottom=if(trash)16.dp else 86.dp)
            .graphicsLayer { translationX=swipePosition }
            .pointerInput(displayedVersion){
                detectHorizontalDragGestures(
                    onDragStart={if(!swipingAway)dragging=true},
                    onDragCancel={dragging=false;if(!swipingAway)swipeOffset=0f},
                    onDragEnd={
                        dragging=false
                        if(!swipingAway&&kotlin.math.abs(swipeOffset)>swipeThreshold){
                            swipingAway=true
                            swipeOffset=if(swipeOffset>0)swipeExit else -swipeExit
                            scope.launch{kotlinx.coroutines.delay(180);action("dismissUpdate","","",null)}
                        }else if(!swipingAway)swipeOffset=0f
                    },
                    onHorizontalDrag={change,amount->if(!swipingAway){change.consume();swipeOffset+=amount}}
                )
            }
            .shadow(4.dp,RoundedCornerShape(13.dp)).background(model.paper,RoundedCornerShape(13.dp))
            .border(1.dp,model.line,RoundedCornerShape(13.dp)).padding(start=13.dp,end=5.dp,top=6.dp,bottom=6.dp),
            verticalAlignment=Alignment.CenterVertically,horizontalArrangement=Arrangement.spacedBy(6.dp)){
            Column(Modifier.weight(1f)){
                Label("Update available",model.ink,13,weight=FontWeight.SemiBold)
                Label("Version "+displayedVersion,model.muted,11)
            }
            Box(Modifier.clip(RoundedCornerShape(9.dp)).background(model.tint).clickable(role=Role.Button){action("update","","",null)}
                .padding(horizontal=13.dp,vertical=10.dp),contentAlignment=Alignment.Center){Label("Update",model.onTint,13,weight=FontWeight.SemiBold)}
            ListAction("close","Dismiss update notice",model.muted){action("dismissUpdate","","",null)}
        }
    }
    if(!model.selecting&&!trash)Box(Modifier.align(Alignment.BottomEnd).padding(end=18.dp,bottom=16.dp).size(56.dp)
        .shadow(6.dp,CircleShape).clip(CircleShape).background(model.tint)
        .semantics { contentDescription="Create note" }.clickable(role=Role.Button){action("create","","",null)},contentAlignment=Alignment.Center){
        NotebookIcon("plus",model.onTint,Modifier.size(27.dp))
    }
    }
}

@Composable private fun NativePullIndicator(model:NativeListModel,refreshing:Boolean,progress:Float,modifier:Modifier){
    val angle=if(refreshing&&ValueAnimator.areAnimatorsEnabled()){
        val rotation by rememberInfiniteTransition(label="pull-sync").animateFloat(0f,360f,
            animationSpec=infiniteRepeatable(tween(850,easing=LinearEasing)),label="sync rotation")
        rotation
    }else progress*300f
    Box(modifier.size(38.dp).shadow(4.dp,CircleShape).background(model.paper,CircleShape)
        .semantics{contentDescription=if(refreshing)"Syncing" else if(progress>=1f)"Release to sync" else "Pull to sync"},
        contentAlignment=Alignment.Center){
        Canvas(Modifier.size(21.dp)){
            drawArc(model.accent,angle-90f,if(refreshing)265f else 100f+progress*210f,
                useCenter=false,style=Stroke(width=2.5.dp.toPx(),cap=StrokeCap.Round))
        }
    }
}

private data class MenuAnchor(val id:String,val rev:String,val top:Float?)
private data class MenuAction(val label:String,val icon:String,val danger:Boolean)
private data class NativeMenuModel(val token:Int,val title:String,val icons:Boolean,val anchor:MenuAnchor?,val items:List<MenuAction>) {
    companion object {
        fun parse(o:JSONObject):NativeMenuModel {
            val entries=o.getJSONArray("items")
            val anchor=o.optJSONObject("anchor")?.let { MenuAnchor(it.getString("id"),it.getString("rev"),if(it.isNull("top"))null else it.optDouble("top").toFloat()) }
            return NativeMenuModel(o.getInt("token"),o.getString("title"),o.getBoolean("icons"),anchor,
                (0 until entries.length()).map { entries.getJSONObject(it).let { row ->
                    MenuAction(row.getString("label"),row.optString("icon"),row.optBoolean("danger"))
                } })
        }
    }
}

@OptIn(ExperimentalFoundationApi::class)
@Composable private fun NativeMenuOverlay(menu:NativeMenuModel, model:NativeListModel, dismissRequested:Boolean, onScrim:(Float)->Unit, finish:(Int)->Unit) {
    val progress=remember(menu.token){Animatable(if(ValueAnimator.areAnimatorsEnabled())0f else 1f)}
    val scrimProgress=remember(menu.token){Animatable(if(ValueAnimator.areAnimatorsEnabled())0f else 1f)}
    var dismissIndex by remember(menu.token){mutableStateOf<Int?>(null)}
    LaunchedEffect(menu.token,dismissRequested){if(dismissRequested&&dismissIndex==null)dismissIndex=-1}
    // Read the animation state in composition (not inside SideEffect), so each
    // drawn scrim frame also updates the system-bar tint before it is displayed.
    val scrimOpacity=.32f*scrimProgress.value
    SideEffect{onScrim(scrimOpacity)}
    LaunchedEffect(menu.token,dismissIndex){
        val index=dismissIndex
        val target=if(index==null)1f else 0f
        if(!ValueAnimator.areAnimatorsEnabled()){
            progress.snapTo(target)
            scrimProgress.snapTo(target)
        }else coroutineScope{
            launch{progress.animateTo(target,tween(if(index==null)220 else 180,easing=CubicBezierEasing(.16f,1f,.3f,1f)))}
            launch{scrimProgress.animateTo(target,tween(if(index==null)220 else 180,easing=CubicBezierEasing(.16f,1f,.3f,1f)))}
        }
        // Keep the overlay mounted until both exit animations are complete.
        if(index!=null)finish(index)
    }
    val dismiss:(Int)->Unit={index->if(dismissIndex==null)dismissIndex=index}
    val context=LocalContext.current
    val density=LocalDensity.current
    BoxWithConstraints(Modifier.fillMaxSize()){
        Box(Modifier.fillMaxSize().background(Color.Black.copy(alpha=scrimOpacity))
            .clickable(interactionSource=remember{MutableInteractionSource()},indication=null){dismiss(-1)})
        val w=maxWidth
        val h=maxHeight
        val compactFolder=menu.title=="Folder options"&&!menu.icons
        val compactNote=menu.title=="Note options"&&!menu.icons&&menu.anchor!=null
        val compactBulk=menu.title=="Move selected notes"&&menu.anchor!=null
        val compact=compactFolder||compactNote||compactBulk
        val top=menu.anchor?.top?.takeIf{it.isFinite()}?.let{with(density){it.toDp()}}?:if(compactFolder)9.dp else null
        val surfaceHeight=if(compact)(menu.items.size*46+10).dp.coerceAtMost((h-24.dp).coerceAtLeast(60.dp)) else 68.dp
        val anchored=(menu.icons||compact)&&top!=null
        val rowHeight=if(compactFolder||compactBulk)42.dp else if(model.compact)48.dp else 60.dp
        val opensBelow=top!=null&&top+rowHeight+8.dp+surfaceHeight+12.dp<=h
        val y=if(anchored&&top!=null){if(opensBelow)top+rowHeight+8.dp else (top-surfaceHeight-8.dp).coerceIn(12.dp,(h-surfaceHeight-12.dp).coerceAtLeast(12.dp))}else 0.dp
        val shape=RoundedCornerShape(if(menu.icons||compact)18.dp else 22.dp)
        val surface=Modifier.align(if(anchored)Alignment.TopEnd else Alignment.Center)
            .padding(horizontal=16.dp).offset(y=y)
            .graphicsLayer{alpha=progress.value;transformOrigin=if(anchored)TransformOrigin(1f,if(opensBelow)0f else 1f) else TransformOrigin.Center;translationY=if(anchored)(1f-progress.value)*(if(opensBelow)-8.dp.toPx() else 8.dp.toPx()) else 0f;scaleX=.86f+.14f*progress.value;scaleY=scaleX}
            .widthIn(max=(w-32.dp).coerceAtLeast(48.dp)).shadow(5.dp,shape).clip(shape)
            .background(model.paper).border(1.dp,model.line,shape)
            .clickable(interactionSource=remember{MutableInteractionSource()},indication=null){}
        if(menu.icons) {
            Row(surface.padding(8.dp).horizontalScroll(rememberScrollState()),verticalAlignment=Alignment.CenterVertically) {
                val buttonWidth=((w-48.dp)/menu.items.size.coerceAtLeast(1)).coerceIn(44.dp,54.dp)
                menu.items.forEachIndexed { index,item ->
                    Box(Modifier.size(buttonWidth,52.dp).clip(RoundedCornerShape(12.dp)).semantics { contentDescription=item.label }
                        .combinedClickable(role=Role.Button,onClick={dismiss(index)},onLongClick={Toast.makeText(context,item.label,Toast.LENGTH_SHORT).show()}),
                        contentAlignment=Alignment.Center) {
                        NotebookIcon(item.icon,if(item.danger)model.danger else model.accent,Modifier.size(23.dp))
                    }
                }
            }
        }else{
            val labeledSurface=if(compact)surface.widthIn(max=(w-32.dp).coerceAtLeast(48.dp)).width(IntrinsicSize.Max) else surface.widthIn(min=(w-48.dp).coerceIn(200.dp,390.dp))
            Column(labeledSurface.heightIn(max=if(compact)surfaceHeight else (h-48.dp).coerceAtLeast(120.dp))
                .verticalScroll(rememberScrollState()).padding(if(compact)5.dp else 20.dp)) {
                if(!compact){
                Row(Modifier.fillMaxWidth(),verticalAlignment=Alignment.CenterVertically){
                    Label(menu.title,model.ink,21,Modifier.weight(1f),FontWeight.Bold,maxLines=2)
                    Box(Modifier.clip(RoundedCornerShape(9.dp)).clickable{dismiss(-1)}.padding(10.dp)){
                        Label("Close",model.accent,14)
                    }
                }
                Spacer(Modifier.height(10.dp))
                }
                menu.items.forEachIndexed{index,item->
                    val color=if(item.danger)model.danger else model.accent
                    Row(Modifier.fillMaxWidth().heightIn(min=46.dp).clip(RoundedCornerShape(10.dp))
                        .clickable(role=Role.Button){dismiss(index)}.padding(horizontal=10.dp,vertical=10.dp),
                        verticalAlignment=Alignment.CenterVertically,horizontalArrangement=Arrangement.spacedBy(12.dp)) {
                        if(item.icon.isNotEmpty())NotebookIcon(item.icon,color,Modifier.size(21.dp))
                        Label(item.label,color,15,Modifier.weight(1f),FontWeight.Medium,maxLines=2)
                    }
                }
            }
        }
    }
}

