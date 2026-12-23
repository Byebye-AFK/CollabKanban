package com.collabKanban.Kanban.Boards;

import com.collabKanban.Kanban.DTO.CreateColumReq;
import com.collabKanban.Kanban.DTO.UpdateColumnTypeReq;
import com.collabKanban.Kanban.Response.ColumResponse;
import com.collabKanban.Kanban.WorkSpace.WorkspaceAccess;
import org.springframework.context.ApplicationEventPublisher;
import org.springframework.http.HttpStatus;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.server.ResponseStatusException;

@Service
public class ColumService {
    // Gap between neighbouring columns, so a column can later be dropped
    // between two others without renumbering the rest.
    static final long POSITION_STEP = 1000L;

    static final String TYPE_REQUIRED = "Say whether the column is To do, In progress or Done";

    private final ColumRepo columRepo;
    private final BoardRepo boardRepo;
    private final WorkspaceAccess access;
    private final ApplicationEventPublisher events;

    public ColumService(ColumRepo columRepo, BoardRepo boardRepo, WorkspaceAccess access,
                        ApplicationEventPublisher events) {
        this.columRepo = columRepo;
        this.boardRepo = boardRepo;
        this.access = access;
        this.events = events;
    }

    // ── Create ───────────────────────────────────────────────────────────
    @Transactional
    public ColumResponse createColum(CreateColumReq req) {
        if (req == null) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Column details are missing");
        }
        String name = BoardMapper.requireName(req.getName(), "Column name is required");
        if (req.getBoardId() == null) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Board is required");
        }
        if (req.getType() == null) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, TYPE_REQUIRED);
        }
        // Authorise first: someone who may not edit the board must not be able to queue on its row lock.
        Board found = boardRepo.findById(req.getBoardId())
                .orElseThrow(() -> new ResponseStatusException(HttpStatus.NOT_FOUND, "Board not found"));
        access.requireBoardEditor(found);
        // Locking the board row (not the top column) serialises creates on the
        // same board, including the very first one, when there is no column to lock.
        // Card create does the same with its column before reading the next position.
        Board board = boardRepo.lockBoard(req.getBoardId())
                .orElseThrow(() -> new ResponseStatusException(HttpStatus.NOT_FOUND, "Board not found"));

        Colum colum = new Colum();
        colum.setName(name);
        colum.setBoard(board);
        colum.setType(req.getType());
        colum.setPosition(req.getPosition() != null ? req.getPosition() : nextPosition(board));

        // Map the saved entity: the id only exists after save.
        ColumResponse response = BoardMapper.toColumResponse(columRepo.save(colum));
        events.publishEvent(new BoardChangedEvent(board.getBoardId(), "cards"));
        return response;
    }

    private long nextPosition(Board board) {
        Colum last = columRepo.findTop(board);
        if (last == null || last.getPosition() == null) {
            return POSITION_STEP;
        }
        return last.getPosition() + POSITION_STEP;
    }

    // ── Read ─────────────────────────────────────────────────────────────
    @Transactional(readOnly = true)
    public ColumResponse getColum(Long id) {
        Colum column = requireColumn(id);
        access.requireBoardReader(column.getBoard());
        return BoardMapper.toColumResponse(column);
    }

    // ── Change type ──────────────────────────────────────────────────────
    // Columns made before types existed have none; this is how they get one,
    // and how a column is moved between To do, In progress and Done.
    @Transactional
    public ColumResponse updateType(Long id, UpdateColumnTypeReq req) {
        if (req == null || req.getType() == null) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, TYPE_REQUIRED);
        }
        Colum column = requireColumn(id);
        access.requireBoardEditor(column.getBoard());
        column.setType(req.getType());
        ColumResponse response = BoardMapper.toColumResponse(columRepo.save(column));
        events.publishEvent(new BoardChangedEvent(column.getBoard().getBoardId(), "column-type"));
        return response;
    }

    // ── Delete ───────────────────────────────────────────────────────────
    // Cascade plus orphan removal delete the column's cards with it.
    @Transactional
    public ColumResponse deleteColum(Long id) {
        Colum column = requireColumn(id);
        access.requireBoardEditor(column.getBoard());
        // The board row is locked before the cards go, as every change that touches many whiteboard tasks does (see
        // WhiteboardService): the cards' tasks return to waiting, and a push must not pick a column being deleted.
        boardRepo.lockBoard(column.getBoard().getBoardId());
        // Then the column, before its cards are read: a card being added to it either lands first and is deleted
        // with the rest, or finds the column gone.
        columRepo.lockForDelete(id);

        ColumResponse response = new ColumResponse();
        response.setColumnId(column.getColumnId());
        response.setName(column.getName());
        response.setPosition(column.getPosition());
        response.setType(column.getType());

        columRepo.delete(column);
        events.publishEvent(new BoardChangedEvent(column.getBoard().getBoardId(), "cards"));
        return response;
    }

    private Colum requireColumn(Long id) {
        if (id == null) {
            throw new ResponseStatusException(HttpStatus.NOT_FOUND, "Column not found");
        }
        return columRepo.findById(id)
                .orElseThrow(() -> new ResponseStatusException(HttpStatus.NOT_FOUND, "Column not found"));
    }
}
