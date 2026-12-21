package com.memento.notes

import android.animation.ValueAnimator
import android.view.animation.DecelerateInterpolator
import android.view.View
import android.widget.FrameLayout
import androidx.compose.animation.core.tween
import androidx.compose.foundation.Image
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.combinedClickable
import androidx.compose.foundation.ExperimentalFoundationApi
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.lazy.rememberLazyListState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.BasicTextField
import androidx.compose.foundation.text.BasicText
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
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
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import org.json.JSONObject

/**
 * Incremental native Android migration. The existing WebView remains the canonical
 * notebook/auth/editor until visual and data-parity checks pass. Only the text-only
 * mobile list uses Compose, built using the original CSS tokens and layout.
 */
class MainActivity : NotesHostActivity() {
    private var listView: ComposeView? = null
    private var model by mutableStateOf<NativeListModel?>(null)

    override fun onNativeList(payload: String) {
        if (!BuildConfig.NATIVE_LIST_PREVIEW) return
        val next = runCatching { NativeListModel.parse(JSONObject(payload)) }.getOrElse {
            onNativeListHidden(); return
        }
        model = next
        val target = listView ?: ComposeView(this).also { view ->
            view.setViewCompositionStrategy(ViewCompositionStrategy.DisposeOnViewTreeLifecycleDestroyed)
            view.setContent {
                model?.let { NativeNoteList(it, ::action) }
            }
            root.addView(view, FrameLayout.LayoutParams(-1, -1))
            listView = view
        }
        val wasVisible = target.visibility == View.VISIBLE && target.isLaidOut
        target.visibility = View.VISIBLE
        if(next.transition in listOf("forward","back") && ValueAnimator.areAnimatorsEnabled()){
            target.animate().cancel()
            target.translationX = root.width * if(next.transition=="forward") .18f else -.18f
            target.alpha = .72f
            target.animate().translationX(0f).alpha(1f).setDuration(230L).setInterpolator(DecelerateInterpolator(1.6f)).start()
        }else if(!wasVisible){
            target.animate().cancel();target.translationX=0f;target.alpha=1f
        }
        // Keep the existing WebView alive to protect editor state and OAuth callbacks.
        // Hide its accessibility tree while the equivalent native list is visible.
        web.importantForAccessibility = View.IMPORTANT_FOR_ACCESSIBILITY_NO_HIDE_DESCENDANTS
    }

    override fun onNativeListHidden() {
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
                           val pinned: Boolean, val locked: Boolean, val chosen: Boolean)
private data class NativeListModel(val folder: String,val heading: String,val search: String,
                                   val rows: List<NoteRow>, val bg: Color,val ink: Color,val muted: Color,
                                   val line: Color,val accent: Color,val tint: Color,val onTint: Color,val danger: Color,
                                   val selecting: Boolean,val selectionCount: Int,val hasTrash: Boolean,val transition: String) {
    companion object {
        fun parse(o: JSONObject): NativeListModel {
            val palette = o.getJSONObject("palette")
            fun color(name: String): Color {
                val raw=palette.getString(name)
                val hex=if(raw.length==4&&raw.startsWith("#"))"#"+raw.drop(1).map{ "$it$it" }.joinToString("") else raw
                return Color(android.graphics.Color.parseColor(hex))
            }
            val rows=o.getJSONArray("rows")
            return NativeListModel(o.getString("folder"),o.getString("heading"),o.getString("search"),
                (0 until rows.length()).map { i -> rows.getJSONObject(i).let {
                    NoteRow(it.getString("id"),it.getString("rev"),it.getString("title"),it.getString("summary"),
                        it.getBoolean("pinned"),it.getBoolean("locked"),it.optBoolean("chosen"))
                } },color("bg"),color("ink"),color("muted"),color("line"),color("accent"),color("tint"),color("on-tint"),color("danger"),o.optBoolean("selecting"),o.optInt("selectionCount"),o.optBoolean("hasTrash"),o.optString("transition"))
        }
    }
}
@Composable private fun Label(text: String,color: Color,size: Int,modifier: Modifier=Modifier,
                              weight: FontWeight=FontWeight.Normal, maxLines: Int=1) {
    BasicText(text,modifier,style=TextStyle(color=color,fontSize=size.sp,fontWeight=weight),maxLines=maxLines,overflow=TextOverflow.Ellipsis)
}
@Composable private fun NotebookIcon(name: String,color: Color,modifier: Modifier=Modifier.size(24.dp)) {
    val resource=when(name) {
        "search"->R.drawable.lucide_search
        "chevron"->R.drawable.lucide_chevron
        "more"->R.drawable.lucide_more
        "lock"->R.drawable.lucide_lock
        "pin"->R.drawable.lucide_pin
        "notes"->R.drawable.lucide_notes
        "select"->R.drawable.lucide_select
        "square"->R.drawable.lucide_square
        "check"->R.drawable.lucide_check
        "move"->R.drawable.lucide_move
        "restore"->R.drawable.lucide_restore
        "trash"->R.drawable.lucide_trash
        "close"->R.drawable.lucide_close
        "plus"->R.drawable.lucide_plus
        else->R.drawable.lucide_edit
    }
    Image(painterResource(resource),contentDescription=null,modifier=modifier,colorFilter=ColorFilter.tint(color))
}
@Composable private fun ListAction(name:String,label:String,color:Color,enabled:Boolean=true,action:()->Unit){
    Box(Modifier.size(42.dp).clip(RoundedCornerShape(12.dp)).semantics { contentDescription=label }
        .clickable(enabled=enabled,role=Role.Button,onClick=action),contentAlignment=Alignment.Center){
        NotebookIcon(name,if(enabled)color else color.copy(alpha=.4f))
    }
}
@OptIn(ExperimentalFoundationApi::class)
@Composable private fun NativeNoteList(model: NativeListModel, action: (String,String,String,Float?)->Unit) {
    var search by remember(model.folder) { mutableStateOf(model.search) }
    val scroll=rememberLazyListState()
    val trash=model.folder=="trash"
    val counts=remember(model.rows){model.rows.groupingBy{it.id}.eachCount()}
    val groups=if(trash) listOf("Recently Deleted" to model.rows) else
        listOf("Pinned" to model.rows.filter { it.pinned }, "Notes" to model.rows.filterNot { it.pinned })
    Box(Modifier.fillMaxSize().background(model.bg)) {
    Column(Modifier.fillMaxSize().padding(start=16.dp,end=16.dp,top=9.dp)) {
        BoxWithConstraints(Modifier.height(42.dp).fillMaxWidth()){
        val centeredWidth=(maxWidth-(if(model.selecting||trash)252.dp else 168.dp)).coerceAtLeast(24.dp)
        BasicText(if(model.selecting) model.selectionCount.toString()+" selected" else model.rows.size.toString()+if(model.rows.size==1)" note" else " notes",
            Modifier.align(Alignment.Center).widthIn(max=centeredWidth),
            style=TextStyle(color=if(model.selecting)model.ink else model.muted,fontSize=if(model.selecting)15.sp else 13.sp,
                fontWeight=if(model.selecting)FontWeight.SemiBold else FontWeight.Medium,textAlign=TextAlign.Center),
            maxLines=1,overflow=TextOverflow.Ellipsis)
        Row(Modifier.fillMaxSize(),verticalAlignment=Alignment.CenterVertically) {
            Box(Modifier.size(width=48.dp,height=42.dp).clip(RoundedCornerShape(12.dp))
                .semantics { contentDescription=if(model.selecting)"Cancel selection" else "Back to folders" }
                .clickable(role=Role.Button){action("folders","","",null)},contentAlignment=Alignment.Center) {
                NotebookIcon(if(model.selecting)"close" else "chevron",model.accent,Modifier.size(28.dp))
            }
            if(model.selecting){
                Spacer(Modifier.weight(1f))
                ListAction("check",if(model.rows.isNotEmpty()&&model.rows.all{it.chosen})"Deselect all notes" else "Select all notes",model.accent,model.rows.isNotEmpty()){action("selectAll","","",null)}
                ListAction(if(trash)"restore" else "move",if(trash)"Restore selected notes" else "Move selected notes",model.accent,model.selectionCount>0){action(if(trash)"bulkRestore" else "bulkMove","","",null)}
                ListAction("trash","Delete selected notes",model.danger,model.selectionCount>0){action("bulkDelete","","",null)}
            }else{
                Spacer(Modifier.weight(1f))
                ListAction("select","Select notes",model.accent,model.rows.isNotEmpty()){action("select","","",null)}
                if(trash)ListAction("trash","Empty trash",model.danger,model.hasTrash){action("emptyTrash","","",null)}
                ListAction("more","Folder options",model.accent){action("menu","","",null)}
            }
        }
        }
        BasicText(model.heading,Modifier.padding(start=5.dp,top=15.dp,bottom=20.dp),
            style=TextStyle(color=model.ink,fontSize=35.sp,fontWeight=FontWeight.Bold,letterSpacing=(-1.2).sp))
        Row(Modifier.fillMaxWidth().heightIn(min=44.dp).border(1.dp,model.line,RoundedCornerShape(13.dp))
            .padding(horizontal=12.dp),verticalAlignment=Alignment.CenterVertically,horizontalArrangement=Arrangement.spacedBy(10.dp)) {
            NotebookIcon("search",model.muted,Modifier.size(18.dp))
            BasicTextField(search,{search=it;action("search",it,"",null)},Modifier.weight(1f),singleLine=true,
                textStyle=TextStyle(color=model.ink,fontSize=16.sp),cursorBrush=SolidColor(model.accent),
                decorationBox={inner->Box(Modifier.padding(vertical=10.dp)){if(search.isEmpty())Label("Search notes",model.muted,16);inner()}})
        }
        Spacer(Modifier.height(16.dp))
        if(model.rows.isEmpty()){
            Column(Modifier.weight(1f).fillMaxWidth().padding(top=48.dp),horizontalAlignment=Alignment.CenterHorizontally){
                NotebookIcon("notes",model.muted,Modifier.size(32.dp));Spacer(Modifier.height(8.dp))
                Label(if(search.isNotBlank())"No matching notes" else if(trash)"No deleted notes" else "No notes yet",model.muted,16)
            }
        }else{
            LazyColumn(Modifier.weight(1f),state=scroll,contentPadding=PaddingValues(bottom=if(model.selecting||trash)12.dp else 88.dp)) {
                groups.filter{it.second.isNotEmpty()}.forEachIndexed { i,(title,rows) ->
                    item(key="group-$title"){
                        Label(title,model.muted,13,Modifier.padding(top=if(i==0)4.dp else 16.dp,start=8.dp,bottom=8.dp),FontWeight.SemiBold)
                    }
                    items(rows,key={if(counts[it.id]==1)it.id else it.id+":"+it.rev}){row->
                        val bounds=remember { arrayOfNulls<Rect>(1) }
                        Row(Modifier.animateItem(fadeInSpec=tween(140),placementSpec=tween(180),fadeOutSpec=tween(120)).fillMaxWidth().heightIn(min=78.dp).onGloballyPositioned{bounds[0]=it.boundsInRoot()}.padding(end=6.dp,bottom=3.dp),
                            verticalAlignment=Alignment.CenterVertically){
                            Row(Modifier.weight(1f).heightIn(min=78.dp).clip(RoundedCornerShape(12.dp)).background(if(row.chosen&&model.selecting)model.tint else Color.Transparent)
                                .combinedClickable(onClick={action("open",row.id,row.rev,null)},onLongClick={action("actions",row.id,row.rev,bounds[0]?.top)})
                                .padding(horizontal=12.dp,vertical=14.dp),verticalAlignment=Alignment.CenterVertically,horizontalArrangement=Arrangement.spacedBy(9.dp)){
                                if(model.selecting)NotebookIcon(if(row.chosen)"check" else "square",model.accent,Modifier.size(22.dp))
                                if(row.pinned)NotebookIcon("pin",model.accent,Modifier.size(17.dp))
                                if(row.locked)NotebookIcon("lock",model.accent,Modifier.size(17.dp))
                                Column(Modifier.weight(1f),verticalArrangement=Arrangement.spacedBy(4.dp)){
                                    Label(row.title,model.ink,16,weight=FontWeight.SemiBold)
                                    Label(row.summary,model.muted,13)
                                }
                            }
                            if(!model.selecting)Box(Modifier.size(36.dp,40.dp).clip(RoundedCornerShape(9.dp)).semantics { contentDescription="Actions for "+row.title }
                                .clickable(role=Role.Button){action("actions",row.id,row.rev,bounds[0]?.top)},contentAlignment=Alignment.Center){
                                NotebookIcon("more",model.muted,Modifier.size(19.dp))
                            }
                        }
                    }
                }
            }
        }
    }
    if(!model.selecting&&!trash)Box(Modifier.align(Alignment.BottomEnd).padding(end=18.dp,bottom=16.dp).size(56.dp)
        .shadow(6.dp,CircleShape).clip(CircleShape).background(model.tint)
        .semantics { contentDescription="Create note" }.clickable(role=Role.Button){action("create","","",null)},contentAlignment=Alignment.Center){
        NotebookIcon("plus",model.onTint,Modifier.size(27.dp))
    }
    }
}
