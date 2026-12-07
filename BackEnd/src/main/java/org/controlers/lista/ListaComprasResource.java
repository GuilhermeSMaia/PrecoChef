package org.controlers.lista;

import java.io.StringReader;
import java.time.LocalDateTime;

import org.controlers.DTO.AuthDTO;
import org.eclipse.microprofile.jwt.JsonWebToken;
import org.entity.ListasCompras;
import org.entity.Usuarios;
import org.repository.UsuarioRepository;

import jakarta.annotation.security.RolesAllowed;
import jakarta.inject.Inject;
import jakarta.json.Json;
import jakarta.json.JsonArray;
import jakarta.json.JsonReader;
import jakarta.transaction.Transactional;
import jakarta.ws.rs.GET;
import jakarta.ws.rs.POST;
import jakarta.ws.rs.PUT;
import jakarta.ws.rs.Path;
import jakarta.ws.rs.core.Response;

// lista de compras do usuário logado. Ela fica só no banco: sem login não há lista
@Path("/lista")
@RolesAllowed({ Usuarios.ROLE_USER, Usuarios.ROLE_ADMIN })
public class ListaComprasResource {
    private static final int MAX_ITENS = 500;

    @Inject
    UsuarioRepository usuarioRepository;
    @Inject
    JsonWebToken jwt;

    // entrada (itens) e saída de todos os endpoints
    public static class ListaDTO {
        public JsonArray itens;
        public LocalDateTime atualizadaEm;
        // há uma lista finalizada para o botão "Refazer última lista"?
        public boolean temUltimaFinalizada;
        public LocalDateTime finalizadaEm;
    }

    @GET
    public Response obter() {
        Usuarios usuario = usuarioLogado();
        if (usuario == null) return Response.status(Response.Status.UNAUTHORIZED).build();

        // quem nunca salvou nada recebe uma lista vazia
        return Response.ok(paraDTO(usuarioRepository.findLista(usuario))).build();
    }

    // substitui a lista em andamento pela enviada (o front chama a cada alteração)
    @PUT
    @Transactional
    public Response salvar(ListaDTO dto) {
        Usuarios usuario = usuarioLogado();
        if (usuario == null) return Response.status(Response.Status.UNAUTHORIZED).build();
        Response invalida = validar(dto);
        if (invalida != null) return invalida;

        ListasCompras lista = obterOuCriar(usuario);
        lista.itens = dto.itens.toString();
        lista.atualizadaEm = LocalDateTime.now();
        lista.persist();

        return Response.ok(paraDTO(lista)).build();
    }

    // guarda a lista enviada como "última finalizada" e esvazia a lista em andamento.
    // Recebe os itens (em vez de usar os salvos) para não perder uma alteração que ainda não tinha sido gravada
    @POST
    @Path("/finalizar")
    @Transactional
    public Response finalizar(ListaDTO dto) {
        Usuarios usuario = usuarioLogado();
        if (usuario == null) return Response.status(Response.Status.UNAUTHORIZED).build();
        Response invalida = validar(dto);
        if (invalida != null) return invalida;
        if (dto.itens.isEmpty()) {
            return Response.status(Response.Status.BAD_REQUEST).entity(new AuthDTO.Erro("A lista está vazia")).build();
        }

        LocalDateTime agora = LocalDateTime.now();
        ListasCompras lista = obterOuCriar(usuario);
        lista.ultimaFinalizadaItens = dto.itens.toString();
        lista.finalizadaEm = agora;
        lista.itens = "[]";
        lista.atualizadaEm = agora;
        lista.persist();

        return Response.ok(paraDTO(lista)).build();
    }

    // troca a lista em andamento por uma cópia da última finalizada
    @POST
    @Path("/refazer")
    @Transactional
    public Response refazer() {
        Usuarios usuario = usuarioLogado();
        if (usuario == null) return Response.status(Response.Status.UNAUTHORIZED).build();

        ListasCompras lista = usuarioRepository.findLista(usuario);
        if (lista == null || lista.ultimaFinalizadaItens == null) {
            return Response.status(Response.Status.NOT_FOUND)
                    .entity(new AuthDTO.Erro("Você ainda não finalizou nenhuma lista")).build();
        }

        lista.itens = lista.ultimaFinalizadaItens;
        lista.atualizadaEm = LocalDateTime.now();
        lista.persist();

        return Response.ok(paraDTO(lista)).build();
    }

    private Response validar(ListaDTO dto) {
        if (dto == null || dto.itens == null) {
            return Response.status(Response.Status.BAD_REQUEST).entity(new AuthDTO.Erro("Itens obrigatórios")).build();
        }
        if (dto.itens.size() > MAX_ITENS) {
            return Response.status(Response.Status.BAD_REQUEST)
                    .entity(new AuthDTO.Erro("A lista pode ter no máximo " + MAX_ITENS + " itens")).build();
        }
        return null;
    }

    private ListasCompras obterOuCriar(Usuarios usuario) {
        ListasCompras lista = usuarioRepository.findLista(usuario);
        if (lista == null) {
            lista = new ListasCompras();
            lista.usuario = usuario;
        }
        return lista;
    }

    private static ListaDTO paraDTO(ListasCompras lista) {
        ListaDTO dto = new ListaDTO();
        if (lista == null) {
            dto.itens = Json.createArrayBuilder().build();
            return dto;
        }
        try (JsonReader reader = Json.createReader(new StringReader(lista.itens))) {
            dto.itens = reader.readArray();
        }
        dto.atualizadaEm = lista.atualizadaEm;
        dto.temUltimaFinalizada = lista.ultimaFinalizadaItens != null;
        dto.finalizadaEm = lista.finalizadaEm;
        return dto;
    }

    private Usuarios usuarioLogado() {
        return usuarioRepository.findById(Long.valueOf(jwt.getSubject()));
    }
}
