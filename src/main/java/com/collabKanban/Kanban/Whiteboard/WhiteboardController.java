package com.collabKanban.Kanban.Whiteboard;

import com.collabKanban.Kanban.Whiteboard.WhiteboardDtos.*;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.*;

/**
 * Thin HTTP layer. WhiteboardService throws ResponseStatusException for every
 * failure (400 / 403 / 404 / 409); deleting a task answers 204, the rest 200.
 */
@RestController
public class WhiteboardController {

    private final WhiteboardService whiteboard;

    public WhiteboardController(WhiteboardService whiteboard) {
        this.whiteboard = whiteboard;
    }

    @GetMapping("/board/{boardId}/whiteboard")
    public ResponseEntity<Whiteboard> list(@PathVariable Long boardId) {
        return ResponseEntity.ok(whiteboard.list(boardId));
    }

    @PostMapping("/board/{boardId}/whiteboard")
    public ResponseEntity<AddedTasks> add(@PathVariable Long boardId, @RequestBody AddTasksReq req) {
        return ResponseEntity.ok(whiteboard.add(boardId, req));
    }

    @PatchMapping("/whiteboard/{id}")
    public ResponseEntity<Item> update(@PathVariable Long id, @RequestBody UpdateTaskReq req) {
        return ResponseEntity.ok(whiteboard.update(id, req));
    }

    @DeleteMapping("/whiteboard/{id}")
    public ResponseEntity<Void> delete(@PathVariable Long id) {
        whiteboard.delete(id);
        return ResponseEntity.noContent().build();
    }

    @PostMapping("/whiteboard/{id}/push")
    public ResponseEntity<Pushed> push(@PathVariable Long id) {
        return ResponseEntity.ok(whiteboard.push(id));
    }

    @DeleteMapping("/board/{boardId}/whiteboard/finished")
    public ResponseEntity<Removed> removeFinished(@PathVariable Long boardId) {
        return ResponseEntity.ok(whiteboard.removeFinished(boardId));
    }
}
