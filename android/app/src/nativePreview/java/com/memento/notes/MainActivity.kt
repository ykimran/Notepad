package com.memento.notes

import android.view.View
import android.widget.FrameLayout
import androidx.compose.animation.core.tween
import androidx.compose.foundation.Canvas
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.combinedClickable
import androidx.compose.foundation.ExperimentalFoundationApi
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.lazy.rememberLazyListState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.BasicTextField
import androidx.compose.foundation.text.BasicText
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.geometry.Rect
import androidx.compose.ui.layout.boundsInRoot
import androidx.compose.ui.layout.onGloballyPositioned
import androidx.compose.ui.geometry.Size
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.Path
import androidx.compose.ui.graphics.SolidColor
import androidx.compose.ui.graphics.StrokeCap
import androidx.compose.ui.graphics.drawscope.Stroke
import androidx.compose.ui.graphics.drawscope.scale
import androidx.compose.ui.platform.ComposeView
import androidx.compose.ui.platform.ViewCompositionStrategy
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.TextStyle
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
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
        target.visibility = View.VISIBLE
        // Keep the existing WebView alive to protect editor state and OAuth callbacks.
        // Hide its accessibility tree while the equivalent native list is visible.
        web.importantForAccessibility = View.IMPORTANT_FOR_ACCESSIBILITY_NO_HIDE_DESCENDANTS
    }

    override fun onNativeListHidden() {
        listView?.visibility = View.GONE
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
                           val pinned: Boolean, val locked: Boolean)
private data class NativeListModel(val folder: String,val heading: String,val search: String,
                                   val rows: List<NoteRow>, val bg: Color,val ink: Color,val muted: Color,
                                   val line: Color,val accent: Color,val tint: Color,val onTint: Color) {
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
                        it.getBoolean("pinned"),it.getBoolean("locked"))
                } },color("bg"),color("ink"),color("muted"),color("line"),color("accent"),color("tint"),color("on-tint"))
        }
    }
}
@Composable private fun Label(text: String,color: Color,size: Int,modifier: Modifier=Modifier,
                              weight: FontWeight=FontWeight.Normal, maxLines: Int=1) {
    BasicText(text,modifier,style=TextStyle(color=color,fontSize=size.sp,fontWeight=weight),maxLines=maxLines,overflow=TextOverflow.Ellipsis)
}
@Composable private fun NotebookIcon(name: String,color: Color,modifier: Modifier=Modifier.size(24.dp)) {
    Canvas(modifier) {
        val step=size.minDimension/24f
        scale(step,step,pivot=Offset.Zero) {
            fun line(x:Float,y:Float,a:Float,b:Float) = drawLine(color,Offset(x,y),Offset(a,b),1.7f,StrokeCap.Round)
            fun circle(x:Float,y:Float,r:Float)=drawCircle(color,r,Offset(x,y),style=Stroke(1.7f))
            fun path(points: List<Pair<Float,Float>>, closed:Boolean=false) {
                val p=Path();p.moveTo(points.first().first,points.first().second)
                points.drop(1).forEach{p.lineTo(it.first,it.second)};if(closed)p.close()
                drawPath(p,color,style=Stroke(1.7f,cap=StrokeCap.Round))
            }
            when(name) {
                "search"->{circle(10.5f,10.5f,6.5f);line(16f,16f,21f,21f)}
                "chevron"->path(listOf(15f to 6f,9f to 12f,15f to 18f))
                "more"->{circle(5f,12f,1f);circle(12f,12f,1f);circle(19f,12f,1f)}
                "lock"->{drawRoundRect(color,Offset(5f,10f),Size(14f,11f),androidx.compose.ui.geometry.CornerRadius(2f),style=Stroke(1.7f))
                    path(listOf(8f to 10f,8f to 6f,10f to 4f,14f to 4f,16f to 6f,16f to 10f));line(12f,14f,12f,17f)}
                "pin"->{path(listOf(15f to 3f,21f to 9f,18f to 10f,16f to 14f,16f to 17f,7f to 17f,7f to 14f,11f to 10f,12f to 6f),true);line(7f,17f,3f,21f)}
                "notes"->{drawRoundRect(color,Offset(4f,3f),Size(16f,18f),androidx.compose.ui.geometry.CornerRadius(3f),style=Stroke(1.7f))
                    line(8f,8f,16f,8f);line(8f,12f,16f,12f);line(8f,16f,13f,16f)}
                "edit"->{path(listOf(12f to 4f,4f to 4f,2f to 6f,2f to 20f,4f to 22f,18f to 22f,20f to 20f,20f to 12f))
                    path(listOf(16f to 3f,21f to 8f,14f to 15f,9f to 16f,10f to 11f,17f to 4f),true)}
            }
        }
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
    Column(Modifier.fillMaxSize().background(model.bg).padding(start=16.dp,end=16.dp,top=9.dp)) {
        Row(Modifier.height(42.dp).fillMaxWidth(),verticalAlignment=Alignment.CenterVertically) {
            Row(Modifier.clip(RoundedCornerShape(12.dp)).clickable(role=Role.Button){action("folders","","",null)}
                .padding(9.dp),verticalAlignment=Alignment.CenterVertically) {
                NotebookIcon("chevron",model.accent,Modifier.size(24.dp))
                Label("Folders",model.accent,16)
            }
            Spacer(Modifier.weight(1f))
            Box(Modifier.size(42.dp).clip(RoundedCornerShape(12.dp)).semantics { contentDescription="Folder options" }
                .clickable(role=Role.Button){action("menu","","",null)},contentAlignment=Alignment.Center) {
                NotebookIcon("more",model.accent)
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
            LazyColumn(Modifier.weight(1f),state=scroll) {
                groups.filter{it.second.isNotEmpty()}.forEachIndexed { i,(title,rows) ->
                    item(key="group-$title"){
                        Label(title,model.muted,13,Modifier.padding(top=if(i==0)4.dp else 16.dp,start=8.dp,bottom=8.dp),FontWeight.SemiBold)
                    }
                    items(rows,key={if(counts[it.id]==1)it.id else it.id+":"+it.rev}){row->
                        val bounds=remember { arrayOfNulls<Rect>(1) }
                        Row(Modifier.animateItem(fadeInSpec=tween(140),placementSpec=tween(180),fadeOutSpec=tween(120)).fillMaxWidth().heightIn(min=78.dp).onGloballyPositioned{bounds[0]=it.boundsInRoot()}.padding(end=6.dp,bottom=3.dp),
                            verticalAlignment=Alignment.CenterVertically){
                            Row(Modifier.weight(1f).heightIn(min=78.dp).clip(RoundedCornerShape(12.dp))
                                .combinedClickable(onClick={action("open",row.id,row.rev,null)},onLongClick={action("actions",row.id,row.rev,bounds[0]?.top)})
                                .padding(horizontal=12.dp,vertical=14.dp),verticalAlignment=Alignment.CenterVertically,horizontalArrangement=Arrangement.spacedBy(9.dp)){
                                if(row.pinned)NotebookIcon("pin",model.accent,Modifier.size(17.dp))
                                if(row.locked)NotebookIcon("lock",model.accent,Modifier.size(17.dp))
                                Column(Modifier.weight(1f),verticalArrangement=Arrangement.spacedBy(4.dp)){
                                    Label(row.title,model.ink,16,weight=FontWeight.SemiBold)
                                    Label(row.summary,model.muted,13)
                                }
                            }
                            Box(Modifier.size(36.dp,40.dp).clip(RoundedCornerShape(9.dp)).semantics { contentDescription="Actions for "+row.title }
                                .clickable(role=Role.Button){action("actions",row.id,row.rev,bounds[0]?.top)},contentAlignment=Alignment.Center){
                                NotebookIcon("more",model.muted,Modifier.size(19.dp))
                            }
                        }
                    }
                }
            }
        }
        Row(Modifier.fillMaxWidth().heightIn(min=70.dp).padding(start=3.dp,end=3.dp,top=5.dp,bottom=12.dp),verticalAlignment=Alignment.CenterVertically){
            Label(model.rows.size.toString()+if(model.rows.size==1)" note" else " notes",model.muted,13,Modifier.weight(1f))
            Box(Modifier.size(52.dp).clip(RoundedCornerShape(17.dp)).background(model.tint)
                .semantics { contentDescription="Create note" }.clickable(enabled=!trash,role=Role.Button){action("create","","",null)},contentAlignment=Alignment.Center){
                NotebookIcon("edit",model.onTint,Modifier.size(24.dp))
            }
        }
    }
}
