<template>
  <main class="commit-review">
    <div v-show="!showDiffViewer" class="commit-review__overview">
      <header class="commit-review__hero">
        <div class="commit-review__intro">
          <p class="commit-review__eyebrow">
            <i class="mdi mdi-source-commit" aria-hidden="true"></i>
            {{ $t('commitHistory.page.eyebrow') }}
          </p>
          <h1>{{ $t('commitHistory.page.title') }}</h1>
          <p>{{ $t('commitHistory.page.description') }}</p>
        </div>
        <div class="commit-review__context" aria-live="polite">
          <span v-if="filter.repoID" :title="getCurrentRepoName()">
            <i class="mdi mdi-source-repository" aria-hidden="true"></i>
            {{ getCurrentRepoName() }}
          </span>
          <span>
            <i class="mdi mdi-source-branch" aria-hidden="true"></i>
            {{ filter.branch || $t('commitHistory.page.noBranch') }}
          </span>
          <span>{{ $t('commitHistory.page.totalCommits', { count: total }) }}</span>
        </div>
      </header>

      <section class="commit-review__filters" :aria-label="$t('commitHistory.page.filtersAria')">
        <form class="commit-review__filter-grid" @submit.prevent="onSearch">
          <label class="commit-review__field">
            <span>{{ $t('commitHistory.filter.repo') }}</span>
            <select
              v-model.number="filter.repoID"
              :disabled="repos.length === 0"
              @focus="fetchRepos"
            >
              <option v-if="repos.length === 0" :value="null">
                {{ $t('commitHistory.page.noRepositories') }}
              </option>
              <option v-for="repo in repos" :key="repo.id" :value="repo.id">
                {{ formatRepoTitle(repo) }}
              </option>
            </select>
          </label>

          <label class="commit-review__field">
            <span>{{ $t('commitHistory.filter.branchLabel') }}</span>
            <select
              v-model="filter.branch"
              :disabled="!filter.repoID || branchOptions.length === 0"
            >
              <option v-if="branchOptions.length === 0" value="">
                {{ $t('commitHistory.filter.branchPlaceholder') }}
              </option>
              <option v-for="branch in branchOptions" :key="branch" :value="branch">
                {{ branch }}
              </option>
            </select>
          </label>

          <label class="commit-review__field">
            <span>{{ $t('commitHistory.filter.startTime') }}</span>
            <input v-model="filter.start" type="datetime-local" />
          </label>

          <label class="commit-review__field">
            <span>{{ $t('commitHistory.filter.endTime') }}</span>
            <input v-model="filter.end" type="datetime-local" />
          </label>

          <label class="commit-review__field">
            <span>{{ $t('commitHistory.filter.author') }}</span>
            <input
              v-model="filter.author"
              type="search"
              :placeholder="$t('commitHistory.filter.authorPlaceholder')"
            />
          </label>

          <div class="commit-review__filter-actions">
            <button type="button" class="commit-review__button is-ghost" @click="resetFilter">
              {{ $t('commitHistory.filter.reset') }}
            </button>
            <button
              type="submit"
              class="commit-review__button is-primary"
              :disabled="filter.repoID == null"
            >
              <i class="mdi mdi-filter-outline" aria-hidden="true"></i>
              {{ $t('commitHistory.filter.search') }}
            </button>
          </div>
        </form>
      </section>

      <section v-if="loadError" class="commit-review__error" role="alert">
        <span aria-hidden="true"><i class="mdi mdi-alert-circle-outline"></i></span>
        <div>
          <h2>{{ $t('commitHistory.page.errorTitle') }}</h2>
          <p>{{ loadError }}</p>
        </div>
        <button type="button" class="commit-review__button is-ghost" @click="retryLoad">
          <i class="mdi mdi-refresh" aria-hidden="true"></i>
          {{ $t('commitHistory.page.retry') }}
        </button>
      </section>

      <section class="commit-review__actions" :aria-label="$t('commitHistory.page.actionsAria')">
        <div v-if="selectedCommits.length" class="commit-review__selection">
          <span class="is-active">
            {{ $t('commitHistory.page.selectedCommits', { count: selectedCommits.length }) }}
          </span>
          <button
            type="button"
            class="commit-review__button is-ghost"
            :disabled="selectedCommits.length === 0"
            @click="openCombinedDialog"
          >
            <i class="mdi mdi-text-box-search-outline" aria-hidden="true"></i>
            {{ $t('commitHistory.actions.report') }}
          </button>
          <button
            type="button"
            class="commit-review__button is-ghost"
            :disabled="selectedCommits.length === 0"
            @click="openCombinedDetailDialog"
          >
            <i class="mdi mdi-file-export-outline" aria-hidden="true"></i>
            {{ $t('commitHistory.actions.details') }}
          </button>
        </div>
        <p v-else class="commit-review__selection-hint">
          <i class="mdi mdi-checkbox-multiple-outline" aria-hidden="true"></i>
          {{ $t('commitHistory.page.selectionHint') }}
        </p>

        <details class="commit-review__more">
          <summary>
            <i class="mdi mdi-dots-horizontal" aria-hidden="true"></i>
            {{ $t('commitHistory.actions.more') }}
          </summary>
          <div class="commit-review__more-menu">
            <button type="button" :disabled="filter.repoID == null" @click="openWeeklyReportDialog">
              <i class="mdi mdi-newspaper-variant-outline" aria-hidden="true"></i>
              {{ $t('commitHistory.actions.weekly') }}
            </button>
            <button
              type="button"
              :disabled="filter.repoID == null || isGeneratingChart"
              :aria-busy="isGeneratingChart"
              @click="openMap1Dialog"
            >
              <i
                :class="[
                  'mdi',
                  isGeneratingChart ? 'mdi-loading mdi-spin' : 'mdi-account-group-outline'
                ]"
                aria-hidden="true"
              ></i>
              {{ $t('commitHistory.actions.contributors') }}
            </button>
            <button
              type="button"
              :disabled="filter.repoID == null || isGeneratingHeatmap"
              :aria-busy="isGeneratingHeatmap"
              @click="openMap2Dialog"
            >
              <i
                :class="[
                  'mdi',
                  isGeneratingHeatmap
                    ? 'mdi-loading mdi-spin'
                    : 'mdi-chart-timeline-variant-shimmer'
                ]"
                aria-hidden="true"
              ></i>
              {{ $t('commitHistory.actions.heatmap') }}
            </button>
            <button type="button" @click="openAuthorMapDialog">
              <i class="mdi mdi-account-edit-outline" aria-hidden="true"></i>
              {{ $t('commitHistory.actions.authorMapping') }}
            </button>
            <button type="button" :disabled="filter.repoID == null" @click="clearCache">
              <i class="mdi mdi-cached" aria-hidden="true"></i>
              {{ $t('commitHistory.actions.clearCacheShort') }}
            </button>
          </div>
        </details>
      </section>

      <section
        class="commit-review__table-shell"
        :aria-label="$t('commitHistory.page.tableAria')"
        :aria-busy="isLoading"
      >
        <div class="commit-review__table-scroll">
          <table class="commit-review__table">
            <colgroup>
              <col class="is-select" />
              <col class="is-hash" />
              <col class="is-time" />
              <col class="is-author" />
              <col />
              <col class="is-actions" />
            </colgroup>
            <thead>
              <tr>
                <th scope="col" class="commit-review__select-cell">
                  <input
                    type="checkbox"
                    :checked="allPageSelected"
                    :indeterminate="somePageSelected"
                    :aria-label="$t('commitHistory.table.selectAll')"
                    @change="toggleCurrentPage($event)"
                  />
                </th>
                <th scope="col">{{ $t('commitHistory.table.colHash') }}</th>
                <th scope="col">{{ $t('commitHistory.table.colTime') }}</th>
                <th scope="col">{{ $t('commitHistory.table.colAuthor') }}</th>
                <th scope="col">{{ $t('commitHistory.table.colMessage') }}</th>
                <th scope="col">{{ $t('commitHistory.table.colActions') }}</th>
              </tr>
            </thead>
            <tbody v-if="isLoading">
              <tr
                v-for="index in 5"
                :key="`loading-${index}`"
                class="commit-review__skeleton-row"
                aria-hidden="true"
              >
                <td><span></span></td>
                <td><span></span></td>
                <td><span></span></td>
                <td><span></span></td>
                <td><span></span></td>
                <td><span></span></td>
              </tr>
            </tbody>
            <tbody v-else-if="commits.length">
              <tr
                v-for="item in commits"
                :key="item.hash"
                :class="{ 'is-selected': isCommitSelected(item) }"
              >
                <td class="commit-review__select-cell">
                  <input
                    type="checkbox"
                    :checked="isCommitSelected(item)"
                    :aria-label="
                      $t('commitHistory.table.selectCommit', { hash: omit(item.hash, 8) })
                    "
                    @change="toggleCommit(item, $event)"
                  />
                </td>
                <td>
                  <code class="commit-review__hash" :title="item.hash">{{
                    omit(item.hash, 8)
                  }}</code>
                </td>
                <td>
                  <time :datetime="item.time" :title="formatTime(item.time)">{{
                    formatTime(item.time)
                  }}</time>
                </td>
                <td>
                  <span
                    class="commit-review__author"
                    :title="formatAuthor(item.authorName, item.authorEmail)"
                  >
                    {{ formatAuthor(item.authorName, item.authorEmail) }}
                  </span>
                </td>
                <td>
                  <span class="commit-review__message" :title="item.message">{{
                    item.message
                  }}</span>
                </td>
                <td>
                  <div class="commit-review__row-actions">
                    <button
                      type="button"
                      class="commit-review__row-action is-review"
                      :disabled="!!isCheckingCode && isCheckingCode !== item.hash"
                      :aria-busy="isCheckingCode === item.hash"
                      :title="$t('commitHistory.table.viewCodeTip')"
                      @click="checkCode(item)"
                    >
                      <i
                        :class="[
                          'mdi',
                          isCheckingCode === item.hash ? 'mdi-loading mdi-spin' : 'mdi-code-braces'
                        ]"
                        aria-hidden="true"
                      ></i>
                      {{ $t('commitHistory.table.viewCode') }}
                    </button>
                    <VMenu location="bottom end" :offset="4">
                      <template #activator="{ props: menuProps }">
                        <button
                          type="button"
                          class="commit-review__row-more-trigger"
                          :aria-label="
                            $t('commitHistory.table.moreForCommit', { hash: omit(item.hash, 8) })
                          "
                          v-bind="menuProps"
                        >
                          <i class="mdi mdi-dots-horizontal" aria-hidden="true"></i>
                        </button>
                      </template>
                      <div class="commit-review__row-more-menu">
                        <button
                          type="button"
                          :title="$t('commitHistory.table.genReportTip')"
                          @click="openReportDialog(item)"
                        >
                          <i class="mdi mdi-text-box-search-outline" aria-hidden="true"></i>
                          {{ $t('commitHistory.table.genReport') }}
                        </button>
                        <button
                          type="button"
                          :title="$t('commitHistory.table.exportDetailsTip')"
                          @click="openDetailDialog(item)"
                        >
                          <i class="mdi mdi-download-outline" aria-hidden="true"></i>
                          {{ $t('commitHistory.table.exportDetails') }}
                        </button>
                      </div>
                    </VMenu>
                  </div>
                </td>
              </tr>
            </tbody>
            <tbody v-else>
              <tr>
                <td colspan="6">
                  <div class="commit-review__empty">
                    <i
                      :class="[
                        'mdi',
                        repos.length ? 'mdi-source-commit-end' : 'mdi-source-repository'
                      ]"
                      aria-hidden="true"
                    ></i>
                    <h2>
                      {{
                        repos.length
                          ? $t('commitHistory.table.emptyTitle')
                          : $t('commitHistory.table.noRepoTitle')
                      }}
                    </h2>
                    <p>
                      {{
                        repos.length
                          ? $t('commitHistory.table.emptyHint')
                          : $t('commitHistory.table.noRepoHint')
                      }}
                    </p>
                    <button
                      v-if="repos.length"
                      type="button"
                      class="commit-review__button is-ghost"
                      @click="resetFilter"
                    >
                      {{ $t('commitHistory.table.emptyReset') }}
                    </button>
                    <button
                      v-else
                      type="button"
                      class="commit-review__button is-primary"
                      @click="router.push({ name: 'repo' })"
                    >
                      <i class="mdi mdi-plus" aria-hidden="true"></i>
                      {{ $t('commitHistory.table.addRepository') }}
                    </button>
                  </div>
                </td>
              </tr>
            </tbody>
          </table>
        </div>

        <footer class="commit-review__pagination">
          <label>
            <span>{{ $t('commitHistory.table.perPage') }}</span>
            <select v-model.number="pendingPageSize" :disabled="isLoading" @change="changePageSize">
              <option v-for="size in [20, 30, 50, 100, 150]" :key="size" :value="size">
                {{ size }}
              </option>
            </select>
          </label>
          <p>{{ $t('commitHistory.table.totalCount', { count: total }) }}</p>
          <div class="commit-review__page-controls">
            <button
              type="button"
              :disabled="filter.page <= 1 || isLoading"
              :aria-label="$t('commitHistory.table.previousPage')"
              @click="changePage(filter.page - 1)"
            >
              <i class="mdi mdi-chevron-left" aria-hidden="true"></i>
            </button>
            <span>{{
              $t('commitHistory.table.pageStatus', {
                current: totalPages ? filter.page : 0,
                total: totalPages
              })
            }}</span>
            <button
              type="button"
              :disabled="filter.page >= totalPages || isLoading"
              :aria-label="$t('commitHistory.table.nextPage')"
              @click="changePage(filter.page + 1)"
            >
              <i class="mdi mdi-chevron-right" aria-hidden="true"></i>
            </button>
          </div>
        </footer>
      </section>
    </div>

    <DiffViewer
      v-model:visible="showDiffViewer"
      :commit-record="diffCommitRecord"
      :can-previous="canReviewPrevious"
      :can-next="canReviewNext"
      :busy="Boolean(isCheckingCode)"
      embedded
      @previous="reviewSiblingCommit(-1)"
      @next="reviewSiblingCommit(1)"
    />

    <!-- **** 批量确认对话框 **** -->
    <v-dialog v-model="confirmCombined" max-width="400">
      <v-card>
        <v-card-title class="text-h6">{{ $t('commitHistory.confirm.title') }}</v-card-title>
        <v-card-text>
          {{ $t('commitHistory.confirm.batchReport', { count: selectedCommits.length }) }}
        </v-card-text>
        <v-card-actions>
          <v-spacer />
          <v-btn text @click="confirmCombined = false">{{
            $t('commitHistory.confirm.cancel')
          }}</v-btn>
          <v-btn color="primary" text @click="handleCombinedConfirm">{{
            $t('commitHistory.confirm.confirm')
          }}</v-btn>
        </v-card-actions>
      </v-card>
    </v-dialog>

    <!-- **** 单条报告确认对话框 **** -->
    <v-dialog v-model="confirmReport" max-width="400">
      <v-card>
        <v-card-title class="text-h6">{{ $t('commitHistory.confirm.title') }}</v-card-title>
        <v-card-text>
          {{ $t('commitHistory.confirm.singleReport', { msg: currentItem?.message }) }}
        </v-card-text>
        <v-card-actions>
          <v-spacer />
          <v-btn text @click="confirmReport = false">{{
            $t('commitHistory.confirm.cancel')
          }}</v-btn>
          <v-btn color="primary" text @click="handleReportConfirm">{{
            $t('commitHistory.confirm.confirm')
          }}</v-btn>
        </v-card-actions>
      </v-card>
    </v-dialog>

    <!-- **** 单条明细确认对话框 **** -->
    <v-dialog v-model="confirmDetail" max-width="400">
      <v-card>
        <v-card-title class="text-h6">{{ $t('commitHistory.confirm.title') }}</v-card-title>
        <v-card-text>
          {{ $t('commitHistory.confirm.singleDetail', { msg: currentItem?.message }) }}
        </v-card-text>
        <v-card-actions>
          <v-spacer />
          <v-btn text @click="confirmDetail = false">{{
            $t('commitHistory.confirm.cancel')
          }}</v-btn>
          <v-btn color="primary" text @click="handleDetailConfirm">{{
            $t('commitHistory.confirm.confirm')
          }}</v-btn>
        </v-card-actions>
      </v-card>
    </v-dialog>

    <!-- **** 批量明细确认对话框 **** -->
    <v-dialog v-model="confirmCombinedDetail" max-width="400">
      <v-card>
        <v-card-title class="text-h6">{{ $t('commitHistory.confirm.title') }}</v-card-title>
        <v-card-text>
          {{ $t('commitHistory.confirm.batchDetail', { count: selectedCommits.length }) }}
        </v-card-text>
        <v-card-actions>
          <v-spacer />
          <v-btn text @click="confirmCombinedDetail = false">{{
            $t('commitHistory.confirm.cancel')
          }}</v-btn>
          <v-btn color="primary" text @click="handleCombinedDetailConfirm">{{
            $t('commitHistory.confirm.confirm')
          }}</v-btn>
        </v-card-actions>
      </v-card>
    </v-dialog>

    <!-- **** 作者马甲设置对话框 **** -->
    <v-dialog v-model="showAuthorMapDialog" max-width="800">
      <v-card>
        <v-card-title class="text-h6 d-flex align-center">
          <v-icon class="mr-2">mdi-account-edit</v-icon>
          {{ $t('commitHistory.authorMapping.title') }}
        </v-card-title>
        <v-card-text>
          <div class="mb-4">
            <v-row align="center">
              <v-col cols="5">
                <v-text-field
                  v-model="newAuthorMapping.original"
                  :label="$t('commitHistory.authorMapping.origName')"
                  density="compact"
                  variant="outlined"
                  :placeholder="$t('commitHistory.authorMapping.origPlaceholder')"
                />
              </v-col>
              <v-col cols="5">
                <v-text-field
                  v-model="newAuthorMapping.alias"
                  :label="$t('commitHistory.authorMapping.vestName')"
                  density="compact"
                  variant="outlined"
                  :placeholder="$t('commitHistory.authorMapping.vestPlaceholder')"
                />
              </v-col>
              <v-col cols="2">
                <v-btn
                  color="primary"
                  @click="addAuthorMapping"
                  :disabled="!newAuthorMapping.original || !newAuthorMapping.alias"
                  density="compact"
                  variant="outlined"
                >
                  {{ $t('commitHistory.authorMapping.addBtn') }}
                </v-btn>
              </v-col>
            </v-row>
          </div>

          <v-divider class="mb-4"></v-divider>

          <div v-if="Object.keys(authorNameMap).length === 0" class="text-center text-grey py-4">
            {{ $t('commitHistory.authorMapping.emptyText') }}
          </div>

          <div v-else>
            <v-list density="compact">
              <v-list-item
                v-for="(alias, original) in authorNameMap"
                :key="original"
                class="border mb-2 rounded"
              >
                <template #prepend>
                  <v-icon>mdi-account</v-icon>
                </template>

                <v-list-item-title>
                  <strong>{{ original }}</strong> → {{ alias }}
                </v-list-item-title>

                <template #append>
                  <v-btn
                    icon="mdi-pencil"
                    size="small"
                    variant="text"
                    @click="editAuthorMapping(original, alias)"
                  ></v-btn>
                  <v-btn
                    icon="mdi-delete"
                    size="small"
                    variant="text"
                    color="error"
                    @click="deleteAuthorMapping(original)"
                  ></v-btn>
                </template>
              </v-list-item>
            </v-list>
          </div>
        </v-card-text>
        <v-card-actions>
          <v-spacer />
          <v-btn text @click="closeAuthorMapDialog">{{
            $t('commitHistory.authorMapping.cancel')
          }}</v-btn>
          <v-btn color="primary" text @click="saveAuthorMap" :loading="isSavingAuthorMap">{{
            $t('commitHistory.authorMapping.save')
          }}</v-btn>
        </v-card-actions>
      </v-card>
    </v-dialog>

    <!-- **** 编辑作者马甲对话框 **** -->
    <v-dialog v-model="showEditAuthorDialog" max-width="400">
      <v-card>
        <v-card-title class="text-h6">{{
          $t('commitHistory.authorMapping.editTitle')
        }}</v-card-title>
        <v-card-text>
          <v-text-field
            v-model="editingAuthor.original"
            :label="$t('commitHistory.authorMapping.origName')"
            density="compact"
            variant="outlined"
            readonly
            class="mb-3"
          />
          <v-text-field
            v-model="editingAuthor.alias"
            :label="$t('commitHistory.authorMapping.vestName')"
            density="compact"
            variant="outlined"
            :placeholder="$t('commitHistory.authorMapping.newVestPlaceholder')"
          />
        </v-card-text>
        <v-card-actions>
          <v-spacer />
          <v-btn text @click="showEditAuthorDialog = false">{{
            $t('commitHistory.authorMapping.cancel')
          }}</v-btn>
          <v-btn
            color="primary"
            text
            @click="updateAuthorMapping"
            :disabled="!editingAuthor.alias"
            >{{ $t('commitHistory.authorMapping.update') }}</v-btn
          >
        </v-card-actions>
      </v-card>
    </v-dialog>

    <!-- **** 热力图选择对话框 **** -->
    <v-dialog v-model="showHeatmapDialog" max-width="600">
      <v-card>
        <v-card-title class="text-h6 d-flex align-center">
          <v-icon class="mr-2">mdi-chart-box</v-icon>
          {{ $t('commitHistory.heatmap.title') }}
        </v-card-title>
        <v-card-text>
          <v-radio-group v-model="heatmapType" class="mb-4">
            <v-radio
              :label="$t('commitHistory.heatmap.labelAll')"
              value="all"
              color="primary"
            ></v-radio>
            <v-radio
              :label="$t('commitHistory.heatmap.labelPicker')"
              value="selected"
              color="primary"
            ></v-radio>
          </v-radio-group>

          <v-expand-transition>
            <div v-if="heatmapType === 'selected'">
              <v-divider class="mb-4"></v-divider>
              <v-chip-group v-model="selectedHeatmapAuthors" multiple column class="mb-4">
                <v-chip
                  v-for="author in heatmapAuthors"
                  :key="author"
                  :value="author"
                  filter
                  variant="outlined"
                  color="primary"
                >
                  {{ authorNameMap[author] ? authorNameMap[author] + '(' + author + ')' : author }}
                </v-chip>
              </v-chip-group>

              <v-alert
                v-if="selectedHeatmapAuthors.length === 0"
                type="info"
                variant="tonal"
                density="compact"
                class="mb-4"
              >
                {{ $t('commitHistory.heatmap.pickAtLeastOne') }}
              </v-alert>

              <v-alert v-else type="success" variant="tonal" density="compact" class="mb-4">
                {{
                  $t('commitHistory.heatmap.selectedSummary', {
                    count: selectedHeatmapAuthors.length,
                    names: formatAuthorList(
                      selectedHeatmapAuthors.map((author) => authorNameMap[author] || author)
                    )
                  })
                }}
              </v-alert>
            </div>
          </v-expand-transition>
        </v-card-text>
        <v-card-actions>
          <v-spacer />
          <v-btn text @click="closeHeatmapDialog">{{ $t('commitHistory.heatmap.cancel') }}</v-btn>
          <v-btn
            color="primary"
            text
            @click="generateHeatmapWithOptions"
            :disabled="heatmapType === 'selected' && selectedHeatmapAuthors.length === 0"
            :loading="isGeneratingHeatmap"
          >
            {{ $t('commitHistory.heatmap.generate') }}
          </v-btn>
        </v-card-actions>
      </v-card>
    </v-dialog>

    <!-- **** 仓库报刊确认对话框 **** -->
    <v-dialog v-model="showWeeklyReportDialog" max-width="500">
      <v-card>
        <v-card-title class="text-h6">{{ $t('commitHistory.weeklyDialog.title') }}</v-card-title>
        <v-card-text>
          <div class="mb-4">
            <v-alert type="info" class="mb-3">
              {{ $t('commitHistory.weeklyDialog.currentRepo', { name: getCurrentRepoName() }) }}
            </v-alert>

            <v-radio-group
              v-model="weeklyReportTimeRange"
              :label="$t('commitHistory.weeklyDialog.rangeLabel')"
            >
              <v-radio
                :label="$t('commitHistory.weeklyDialog.rangeCurrentFilter')"
                value="current"
                :disabled="!filter.start || !filter.end"
              >
                <template #label>
                  <span>{{ $t('commitHistory.weeklyDialog.rangeCurrentFilter') }}</span>
                  <span v-if="filter.start && filter.end" class="text-grey ml-2">
                    {{
                      $t('commitHistory.weeklyDialog.rangeFilterFmt', {
                        start: filter.start,
                        end: filter.end
                      })
                    }}
                  </span>
                  <span v-else class="text-red ml-2">{{
                    $t('commitHistory.weeklyDialog.rangePickFilter')
                  }}</span>
                </template>
              </v-radio>
              <v-radio :label="$t('commitHistory.weeklyDialog.rangeWeek')" value="week"></v-radio>
              <v-radio :label="$t('commitHistory.weeklyDialog.rangeMonth')" value="month"></v-radio>
            </v-radio-group>
          </div>
        </v-card-text>
        <v-card-actions>
          <v-spacer />
          <v-btn text @click="closeWeeklyReportDialog">{{
            $t('commitHistory.weeklyDialog.cancel')
          }}</v-btn>
          <v-btn color="success" text @click="generateWeeklyReportConfirm">{{
            $t('commitHistory.weeklyDialog.confirm')
          }}</v-btn>
        </v-card-actions>
      </v-card>
    </v-dialog>
  </main>
  <AnalysisReportModal
    v-model="showAnalysisModal"
    :repo-i-d="analysisRepoID || String(filter.repoID)"
    :target-path="analysisTargetPath || ''"
    :scope-text="
      analysisScopeText ||
      t('commitHistory.analysisScopeFallback', {
        hash: analysisCommitRecord?.[0]?.Hash?.substring(0, 8)
      })
    "
    :whole-repo="analysisWholeRepo !== undefined ? analysisWholeRepo : false"
    :api="analysisApi || 'commitsResearch'"
    :count="analysisCount || analysisCommitRecord?.[0]?.FileDiffs?.length || 0"
    :commit-record="analysisCommitRecord"
    :start-time="analysisStartTime"
    :end-time="analysisEndTime"
    :whole-code="false"
  />
  <v-snackbar v-model="snackbar.show" :timeout="snackbar.timeout" :color="snackbar.color" top>
    {{ snackbar.message }}
  </v-snackbar>
</template>

<script setup lang="ts">
import { ref, reactive, computed, nextTick, onMounted, watch } from 'vue'
import { useI18n } from 'vue-i18n'
import { useRouter } from 'vue-router'
import {
  listRepos,
  filterCommits,
  listBranches,
  enrichFileDiffs,
  clearCommitsCache,
  exportCommitDetails,
  generateHeatmap,
  generateContributionChart,
  getConfig,
  updateConfig
} from '../service/api.js'

const { locale, t } = useI18n()
const router = useRouter()
import { VCard, VRow, VCol, VTextField, VBtn, VSnackbar, VIcon, VMenu } from 'vuetify/components'
import DiffViewer from './DiffViewer.vue'
import AnalysisReportModal from '../components/ai/AnalysisReportModal.vue'
import type { CommitRecord } from '../types/commit.ts'
const showDiffViewer = ref(false)
const diffCommitRecord = ref<CommitRecord | null>(null)
const showAnalysisModal = ref(false)
// 将analysisCommitRecord的类型从CommitRecord | null改为CommitRecord[] | null
const analysisCommitRecord = ref<CommitRecord[] | null>(null)
const isCheckingCode = ref<string | null>(null) // 用于跟踪正在加载的 commit hash
const overviewScrollY = ref(0)
const isGeneratingChart = ref(false) // 用于跟踪贡献榜生成状态
const isGeneratingHeatmap = ref(false) // 用于跟踪热力图生成状态

// 分析报告相关变量
const analysisRepoID = ref('')
const analysisTargetPath = ref('')
const analysisScopeText = ref('')
const analysisWholeRepo = ref<boolean | undefined>(undefined)
const analysisApi = ref('')
const analysisCount = ref(0)
const analysisStartTime = ref<string | undefined>(undefined)
const analysisEndTime = ref<string | undefined>(undefined)

// 用来控制错误提示
const snackbar = reactive({
  show: false as boolean,
  message: '' as string,
  timeout: 3000 as number,
  color: 'info' as string
})

const repos = ref<Array<{ id: number; name: string }>>([])
const commits = ref<
  Array<{ hash: string; authorName: string; authorEmail: string; message: string; time: string }>
>([])
const selectedCommits = ref<typeof commits.value>([])
const total = ref<number>(0)
const isLoading = ref(false)
const loadError = ref('')
const loadErrorKind = ref<'repos' | 'commits' | ''>('')
const confirmCombined = ref(false) // 批量确认框
const confirmReport = ref(false) // 单条报告确认框
const confirmDetail = ref(false) // 单条明细确认框
const confirmCombinedDetail = ref(false) // 批量明细确认框
const currentItem = ref<(typeof commits.value)[0] | null>(null) // 暂存当前行

const branchOptions = ref<string[]>([])

const selectedCommitHashes = computed(
  () => new Set(selectedCommits.value.map((commit) => commit.hash))
)
const allPageSelected = computed(
  () =>
    commits.value.length > 0 &&
    commits.value.every((commit) => selectedCommitHashes.value.has(commit.hash))
)
const somePageSelected = computed(
  () =>
    !allPageSelected.value &&
    commits.value.some((commit) => selectedCommitHashes.value.has(commit.hash))
)
const activeReviewIndex = computed(() =>
  commits.value.findIndex((commit) => commit.hash === diffCommitRecord.value?.Hash)
)
const canReviewPrevious = computed(() => activeReviewIndex.value > 0)
const canReviewNext = computed(
  () => activeReviewIndex.value >= 0 && activeReviewIndex.value < commits.value.length - 1
)

function isCommitSelected(commit: (typeof commits.value)[0]) {
  return selectedCommitHashes.value.has(commit.hash)
}

function toggleCommit(commit: (typeof commits.value)[0], event: Event) {
  const checked = (event.currentTarget as HTMLInputElement).checked
  if (checked) {
    if (!isCommitSelected(commit)) selectedCommits.value = [...selectedCommits.value, commit]
    return
  }
  selectedCommits.value = selectedCommits.value.filter((item) => item.hash !== commit.hash)
}

function toggleCurrentPage(event: Event) {
  const checked = (event.currentTarget as HTMLInputElement).checked
  const pageHashes = new Set(commits.value.map((commit) => commit.hash))
  if (checked) {
    const existing = new Map(selectedCommits.value.map((commit) => [commit.hash, commit]))
    for (const commit of commits.value) existing.set(commit.hash, commit)
    selectedCommits.value = Array.from(existing.values())
    return
  }
  selectedCommits.value = selectedCommits.value.filter((commit) => !pageHashes.has(commit.hash))
}

// 作者马甲相关变量
const showAuthorMapDialog = ref(false)
const showEditAuthorDialog = ref(false)
const authorNameMap = ref<Record<string, string>>({})
const isSavingAuthorMap = ref(false)
const newAuthorMapping = reactive({
  original: '',
  alias: ''
})
const editingAuthor = reactive({
  original: '',
  alias: ''
})

// 热力图选择相关变量
const showHeatmapDialog = ref(false)
const heatmapAuthors = ref<string[]>([])
const selectedHeatmapAuthors = ref<string[]>([])
const heatmapType = ref<'all' | 'selected'>('all')

// 仓库报刊相关变量
const showWeeklyReportDialog = ref(false)
const weeklyReportTimeRange = ref<'current' | 'week' | 'month'>('week')

const filter = reactive({
  repoID: null as number | null,
  branch: '' as string,
  start: '' as string,
  end: '' as string,
  author: '' as string,
  page: 1 as number,
  pageSize: 20 as number
})
const pendingPageSize = ref(filter.pageSize)
let branchRequestSequence = 0
let commitRequestSequence = 0

// 在 onMounted 中从 localStorage 初始化 repoID 和 branch
onMounted(() => {
  // 先检查新的localStorage结构
  let savedSelections = localStorage.getItem('repoSelections')
  let lastRepoID: number | null = null

  // 如果没有新结构，检查旧的localStorage并迁移
  if (!savedSelections) {
    const oldSelection = localStorage.getItem('repoSelection')
    if (oldSelection) {
      try {
        const { repoID, branch } = JSON.parse(oldSelection)
        if (repoID) {
          // 迁移到新结构
          const newSelections = {}
          newSelections[repoID] = { repoID, branch: branch || '' }
          localStorage.setItem('repoSelections', JSON.stringify(newSelections))
          localStorage.removeItem('repoSelection') // 清除旧数据
          savedSelections = JSON.stringify(newSelections)
          lastRepoID = repoID
        }
      } catch (e) {
        console.error('迁移旧localStorage数据失败:', e)
        localStorage.removeItem('repoSelection')
      }
    }
  }

  if (savedSelections) {
    try {
      const repoSelections = JSON.parse(savedSelections)

      // 如果没有从迁移中获得lastRepoID，尝试从现有数据中找到最后使用的仓库
      if (!lastRepoID) {
        // 首先尝试从 lastUsedRepoID 中获取最后使用的仓库
        const savedLastRepoID = localStorage.getItem('lastUsedRepoID')
        if (savedLastRepoID) {
          const parsedLastRepoID = parseInt(savedLastRepoID, 10)
          // 确保这个仓库ID在repoSelections中存在
          if (repoSelections[parsedLastRepoID]) {
            lastRepoID = parsedLastRepoID
          }
        }

        // 如果还是没有找到，则使用第一个找到的仓库作为fallback
        if (!lastRepoID) {
          const repoIDs = Object.keys(repoSelections)
          if (repoIDs.length > 0) {
            lastRepoID = parseInt(repoIDs[0], 10)
          }
        }
      }

      if (lastRepoID && repoSelections[lastRepoID]) {
        const { repoID, branch } = repoSelections[lastRepoID]
        filter.repoID = parseInt(repoID, 10)
        if (branch) {
          filter.branch = branch
        }

        // 仓库 watcher 负责加载分支，分支 watcher 负责刷新提交，避免重复请求链。
        fetchRepos()
      } else {
        // 如果 localStorage 中没有有效的 repoID，则正常获取仓库列表
        fetchRepos()
      }
    } catch (e) {
      console.error('解析localStorage数据失败:', e)
      // 如果解析失败，清除无效数据并正常获取仓库列表
      localStorage.removeItem('repoSelections')
      localStorage.removeItem('repoSelection')
      fetchRepos()
    }
  } else {
    // 如果 localStorage 中没有保存数据，则正常获取仓库列表
    fetchRepos()
  }

  // 加载作者马甲配置
  loadAuthorNameMap()
})

// 保存仓库和分支选择到 localStorage 的统一函数
function saveRepoSelection() {
  if (filter.repoID) {
    try {
      // 获取现有的所有仓库选择记录
      const existingData = localStorage.getItem('repoSelections')
      let repoSelections = {}

      if (existingData) {
        repoSelections = JSON.parse(existingData)
      }

      // 更新当前仓库的分支信息
      repoSelections[filter.repoID] = {
        repoID: filter.repoID,
        branch: filter.branch || ''
      }

      // 保存更新后的数据
      localStorage.setItem('repoSelections', JSON.stringify(repoSelections))

      // 记录最后使用的仓库ID
      localStorage.setItem('lastUsedRepoID', filter.repoID.toString())
    } catch (e) {
      console.error('保存仓库选择失败:', e)
    }
  }
}

// 监听 filter.repoID 的变化
watch(
  () => filter.repoID,
  (newRepoID, oldRepoID) => {
    if (newRepoID !== oldRepoID) {
      if (newRepoID !== null) {
        // 当仓库切换时，重置分支选择
        if (newRepoID !== oldRepoID) {
          filter.branch = '' // 重置分支选择
        }
      }
    }
  }
)

// 监听 filter.branch 的变化
watch(
  () => filter.branch,
  (newBranch, oldBranch) => {
    if (newBranch !== oldBranch && filter.repoID !== null) {
      // 当分支切换时，保存仓库和分支选择
      saveRepoSelection()
    }
  }
)
const totalPages = computed(() => Math.ceil(total.value / filter.pageSize))

/**
 * 拉取分支列表并写入 branchOptions。
 * 若当前 repoForm.branch 不在列表中则自动设为第一个分支，
 * 然后立即刷新提交列表。
 */
async function ensureBranch(repoID) {
  const requestSequence = ++branchRequestSequence
  try {
    // 1️⃣ 先从 localStorage 中读取该仓库保存的分支信息
    const savedSelections = localStorage.getItem('repoSelections')
    let savedBranch: string | null = null

    if (savedSelections) {
      try {
        const repoSelections = JSON.parse(savedSelections)
        if (repoSelections[repoID] && repoSelections[repoID].branch) {
          savedBranch = repoSelections[repoID].branch
        }
      } catch (e) {
        console.error('解析 localStorage 中的分支信息失败:', e)
      }
    }

    // 2️⃣ 调用后端接口获取该仓库的所有分支列表
    const res = await listBranches(repoID)
    if (requestSequence !== branchRequestSequence || filter.repoID !== repoID) return false

    if (res.status === 200 && Array.isArray(res.data.data)) {
      const options = res.data.data
      branchOptions.value = options

      // 3️⃣ 如果缓存分支存在且在当前列表中，则直接使用缓存分支；否则回退到第一个分支
      if (savedBranch && options.includes(savedBranch)) {
        filter.branch = savedBranch
      } else if (options.length > 0) {
        filter.branch = options[0]
      } else {
        filter.branch = ''
      }

      // 4️⃣ 不论是“读取到缓存分支”还是“回退到列表第一个分支”，都要立刻保存到 localStorage
      saveRepoSelection()
      return true
    }
  } catch (e: any) {
    if (requestSequence !== branchRequestSequence || filter.repoID !== repoID) return false
    console.error('获取分支列表失败', e.response?.data || e)
    showLocalSnackbar(e.response?.data || e, 'error')
  }
  return false
}

function formatAuthor(authorName, authorEmail) {
  // 检查是否有马甲名称映射
  const aliasName = authorNameMap.value[authorName]
  const displayName = aliasName || authorName
  return `${displayName} <${authorEmail}>`
}

function showLocalSnackbar(message: string, color: string) {
  // 新增
  snackbar.message = message
  snackbar.color = color // 需要在 snackbar 对象里补 color 字段
  snackbar.show = true
}

// ========= 打开对话框的触发函数 =========
function openCombinedDialog() {
  confirmCombined.value = true
}
function openCombinedDetailDialog() {
  confirmCombinedDetail.value = true
}
function openReportDialog(item) {
  currentItem.value = item
  confirmReport.value = true
}
function openDetailDialog(item) {
  currentItem.value = item
  confirmDetail.value = true
}

async function openMap1Dialog() {
  if (filter.repoID == null) {
    showLocalSnackbar(t('commitHistory.snackbar.pickRepo'), 'warning')
    return
  }

  isGeneratingChart.value = true
  try {
    if (!confirm(t('commitHistory.confirm.genContributors'))) {
      return
    }
    showLocalSnackbar(t('commitHistory.snackbar.genContribStart'), 'info')
    const startTime = filter.start ? new Date(filter.start).toISOString().split('T')[0] : undefined
    const endTime = filter.end ? new Date(filter.end).toISOString().split('T')[0] : undefined
    const res = await generateContributionChart(filter.repoID!, startTime || '', endTime || '')
    if (res.status === 200) {
      showLocalSnackbar(t('commitHistory.snackbar.genContribOk'), 'success')
    } else {
      showLocalSnackbar(t('commitHistory.snackbar.genContribFail'), 'error')
    }
  } catch (e: any) {
    console.error('生成贡献榜失败:', e)
    showLocalSnackbar(
      t('commitHistory.snackbar.genContribFailWithErr', {
        message: e.response?.data?.message || e.message || t('commitHistory.snackbar.unknownError')
      }),
      'error'
    )
  } finally {
    isGeneratingChart.value = false
  }
}

async function openMap2Dialog() {
  if (filter.repoID == null) {
    showLocalSnackbar(t('commitHistory.snackbar.pickRepo'), 'warning')
    return
  }

  // 检查是否已有作者列表，如果没有则提示用户先加载提交记录
  if (heatmapAuthors.value.length === 0) {
    showLocalSnackbar(t('commitHistory.snackbar.loadCommitsFirst'), 'warning')
    return
  }

  // 重置选择状态
  heatmapType.value = 'all'
  selectedHeatmapAuthors.value = []

  // 打开选择对话框
  showHeatmapDialog.value = true
}

// ========= 清理缓存功能 =========
async function clearCache() {
  if (filter.repoID == null) {
    showLocalSnackbar(t('commitHistory.snackbar.pickRepo'), 'warning')
    return
  }

  // 二次确认
  const confirmed = confirm(t('commitHistory.confirm.cleanCache'))
  if (!confirmed) {
    return
  }

  try {
    showLocalSnackbar(t('commitHistory.snackbar.cleanCacheStart'), 'info')
    await clearCommitsCache(filter.repoID)
    showLocalSnackbar(t('commitHistory.snackbar.cleanCacheOk'), 'success')
    // 清理缓存后重新查询
    await fetchCommits()
  } catch (e: any) {
    showLocalSnackbar(
      t('commitHistory.snackbar.cleanCacheFail', { message: e.response?.data || e }),
      'error'
    )
  }
}

// ========= 确认后的实际执行 =========
function handleCombinedConfirm() {
  confirmCombined.value = false
  generateCombinedReport()
}
function handleCombinedDetailConfirm() {
  confirmCombinedDetail.value = false
  generateCombinedDetail()
}
function handleReportConfirm() {
  confirmReport.value = false
  if (currentItem.value) generateAnalysisReport(currentItem.value)
}
function handleDetailConfirm() {
  confirmDetail.value = false
  if (currentItem.value) generateDetailReport(currentItem.value)
}

async function generateAnalysisReport(item: (typeof commits.value)[0]) {
  try {
    const preload = {
      Hash: item.hash,
      AuthorName: item.authorName,
      AuthorEmail: item.authorEmail,
      Message: item.message,
      Time: item.time
    }
    const res = await enrichFileDiffs(filter.repoID!, preload)
    const enriched = res.data.data
    // 设置完整的提交记录并打开分析报告弹窗
    analysisCommitRecord.value = [enriched]
    // 重置分析报告参数为默认值
    analysisRepoID.value = ''
    analysisTargetPath.value = ''
    analysisScopeText.value = ''
    analysisWholeRepo.value = undefined
    analysisApi.value = ''
    analysisCount.value = 0
    analysisStartTime.value = undefined
    analysisEndTime.value = undefined
    showAnalysisModal.value = true
  } catch (e: any) {
    showLocalSnackbar(
      t('commitHistory.snackbar.loadDetailFail', { message: e.response?.data || e }),
      'error'
    )
  }
}
async function generateDetailReport(item: (typeof commits.value)[0]) {
  try {
    showLocalSnackbar(t('commitHistory.snackbar.exportingDetail'), 'info')

    const payload = {
      Hash: item.hash,
      AuthorName: item.authorName,
      AuthorEmail: item.authorEmail,
      Message: item.message,
      Time: item.time
    }
    const res = await enrichFileDiffs(filter.repoID!, payload)
    const enriched = res.data.data

    // 调用导出接口
    const exportRes = await exportCommitDetails([enriched])

    // // 处理文件下载
    // const blob = new Blob([exportRes.data], { type: 'text/csv;charset=utf-8' })
    // const url = window.URL.createObjectURL(blob)
    // const link = document.createElement('a')
    // link.href = url

    // // 从响应头获取文件名，如果没有则使用默认名称
    // const contentDisposition = exportRes.headers['content-disposition']
    // let filename = `提交明细_${item.hash.substring(0, 8)}.csv`
    // if (contentDisposition) {
    //   const filenameMatch = contentDisposition.match(/filename="?([^"]+)"?/)
    //   if (filenameMatch) {
    //     filename = filenameMatch[1]
    //   }
    // }

    // link.download = filename
    // document.body.appendChild(link)
    // link.click()
    // document.body.removeChild(link)
    // window.URL.revokeObjectURL(url)

    showLocalSnackbar(t('commitHistory.snackbar.exportDetailOk'), 'success')
  } catch (e: any) {
    showLocalSnackbar(
      t('commitHistory.snackbar.exportDetailFail', { message: e.response?.data || e }),
      'error'
    )
  }
}
async function generateCombinedReport() {
  const commitsPayload = selectedCommits.value.map((item) => ({
    Hash: item.hash,
    AuthorName: item.authorName,
    AuthorEmail: item.authorEmail,
    Message: item.message,
    Time: item.time
  }))
  try {
    showLocalSnackbar(t('commitHistory.snackbar.loadingDetails'), 'info')
    // 并行获取所有选中提交的完整 commitRecords
    const promises = commitsPayload.map((c) => enrichFileDiffs(filter.repoID!, c))
    const results = await Promise.all(promises)
    // 收集所有完整的commitRecords成一个list
    const commitRecords = results.map((r) => r.data.data)

    // 直接将commitRecords列表传给analysisCommitRecord
    analysisCommitRecord.value = commitRecords
    // 重置分析报告参数为默认值
    analysisRepoID.value = ''
    analysisTargetPath.value = ''
    analysisScopeText.value = ''
    analysisWholeRepo.value = undefined
    analysisApi.value = ''
    analysisCount.value = 0
    analysisStartTime.value = undefined
    analysisEndTime.value = undefined
    showAnalysisModal.value = true

    showLocalSnackbar(
      t('commitHistory.snackbar.batchReportLoaded', { count: commitRecords.length }),
      'success'
    )
  } catch (error) {
    console.error('生成综合报告失败:', error)
    showLocalSnackbar(t('commitHistory.snackbar.batchReportFail'), 'error')
  }
}
async function generateCombinedDetail() {
  const commitsPayload = selectedCommits.value.map((item) => ({
    Hash: item.hash,
    AuthorName: item.authorName,
    AuthorEmail: item.authorEmail,
    Message: item.message,
    Time: item.time
  }))
  try {
    showLocalSnackbar(t('commitHistory.snackbar.loadingDetails'), 'info')
    // 并行获取所有选中提交的完整 commitRecords
    const promises = commitsPayload.map((c) => enrichFileDiffs(filter.repoID!, c))
    const results = await Promise.all(promises)
    // 收集所有完整的commitRecords成一个list
    const commitRecords = results.map((r) => r.data.data)

    // 调用导出接口生成综合明细
    const exportRes = await exportCommitDetails(commitRecords)

    showLocalSnackbar(
      t('commitHistory.snackbar.batchDetailGen', { count: commitRecords.length }),
      'success'
    )
  } catch (error) {
    console.error('生成综合明细失败:', error)
    showLocalSnackbar(t('commitHistory.snackbar.batchDetailFail'), 'error')
  }
}
async function checkCode(item: (typeof commits.value)[0]) {
  if (!showDiffViewer.value && typeof window !== 'undefined') overviewScrollY.value = window.scrollY
  isCheckingCode.value = item.hash
  try {
    const payload = {
      Hash: item.hash,
      AuthorName: item.authorName,
      AuthorEmail: item.authorEmail,
      Message: item.message,
      Time: item.time
    }
    const res = await enrichFileDiffs(filter.repoID!, payload)
    diffCommitRecord.value = res.data.data
    showDiffViewer.value = true // ← 打开弹窗
  } catch (e: any) {
    showLocalSnackbar(
      t('commitHistory.snackbar.loadDetailFail', { message: e.response?.data || e }),
      'error'
    )
  } finally {
    isCheckingCode.value = null
  }
}

async function reviewSiblingCommit(offset: -1 | 1) {
  const target = commits.value[activeReviewIndex.value + offset]
  if (!target || isCheckingCode.value) return
  await checkCode(target)
}

watch(showDiffViewer, async (visible) => {
  if (visible || typeof window === 'undefined') return
  await nextTick()
  window.scrollTo({ top: overviewScrollY.value, behavior: 'auto' })
})

function resetFilter() {
  filter.start = ''
  filter.end = ''
  filter.author = ''
  filter.page = 1
  filter.pageSize = 20
  total.value = 0
  commits.value = []
  selectedCommits.value = [] // 清理多选状态
  isLoading.value = false
  fetchCommits()
}

function omit(str, limit) {
  if (str.length > limit) {
    return `${str.substring(0, limit)}...`
  }
  return str
}

function formatTime(iso: string) {
  const date = new Date(iso)
  if (Number.isNaN(date.getTime())) return iso
  return new Intl.DateTimeFormat(locale.value || undefined, {
    year: 'numeric',
    month: 'short',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit'
  }).format(date)
}

function formatRepoTitle(item) {
  if (!item.desc) {
    return item.name
  } else {
    return t('commitHistory.page.repoWithDescription', {
      description: omit(item.desc, 15),
      name: item.name
    })
  }
}

function formatAuthorList(authors: string[]) {
  return new Intl.ListFormat(locale.value || undefined, {
    style: 'short',
    type: 'conjunction'
  }).format(authors)
}

async function fetchRepos() {
  try {
    const res = await listRepos()
    const list = Array.isArray(res.data) ? res.data : res.data.data

    // 将列表按id降序排序
    const sortedList = list
      .filter((repo) => repo.repo_url !== null && repo.repo_url !== '')
      .sort((a, b) => b.id - a.id)

    repos.value = sortedList.map((repo) => ({
      id: repo.id,
      name: repo.name,
      branch: repo.branch,
      local_path: repo.local_path,
      username: repo.username,
      password: repo.password,
      desc: repo.desc,
      repo_url: repo.repo_url
    }))

    // 如果有仓库且未选择仓库ID,设置第一个仓库为默认值
    if (repos.value.length > 0 && filter.repoID == null) {
      filter.repoID = repos.value[0].id
    }
    if (loadErrorKind.value === 'repos') {
      loadError.value = ''
      loadErrorKind.value = ''
    }
  } catch (err: any) {
    // 捕获接口错误并弹出提示
    const message = t('commitHistory.snackbar.repoListFail', {
      message: err.response?.data || err
    })
    loadError.value = message
    loadErrorKind.value = 'repos'
    snackbar.message = message
    snackbar.show = true
  }
}

function invalidateCommitRequests() {
  commitRequestSequence += 1
  isLoading.value = false
}

async function fetchCommits({
  preserveSelection = false,
  page: requestedPage = filter.page,
  pageSize: requestedPageSize = filter.pageSize
} = {}) {
  if (filter.repoID == null) {
    invalidateCommitRequests()
    commits.value = []
    selectedCommits.value = [] // 清理多选状态
    total.value = 0
    heatmapAuthors.value = [] // 清理作者列表
    return 'error'
  }

  const requestSequence = ++commitRequestSequence
  const repoID = filter.repoID
  const branch = filter.branch
  isLoading.value = true
  if (!preserveSelection) selectedCommits.value = []
  const startTime = filter.start ? new Date(filter.start).toISOString() : undefined
  const endTime = filter.end ? new Date(filter.end).toISOString() : undefined
  const params = {
    repoID: String(repoID),
    branch: branch || undefined,
    start: startTime,
    end: endTime,
    author: filter.author || undefined,
    page: requestedPage,
    size: requestedPageSize
  }
  try {
    const res = await filterCommits(params)
    if (
      requestSequence !== commitRequestSequence ||
      filter.repoID !== repoID ||
      filter.branch !== branch
    ) {
      return 'stale'
    }

    const raw = res.data.data
    filter.page = requestedPage
    filter.pageSize = requestedPageSize
    pendingPageSize.value = requestedPageSize
    total.value = res.data.total
    commits.value = Array.isArray(raw)
      ? raw.map((item) => ({
          hash: item.Hash,
          authorName: item.AuthorName,
          authorEmail: item.AuthorEmail,
          message: item.Message,
          time: item.Time
        }))
      : []

    // 提取作者列表用于热力图功能
    if (Array.isArray(raw) && raw.length > 0) {
      const authors = [...new Set(raw.map((item) => item.AuthorName))]
      heatmapAuthors.value = authors.sort()
    } else {
      heatmapAuthors.value = []
    }
    if (loadErrorKind.value === 'commits') {
      loadError.value = ''
      loadErrorKind.value = ''
    }
    return 'success'
  } catch (err: any) {
    if (
      requestSequence !== commitRequestSequence ||
      filter.repoID !== repoID ||
      filter.branch !== branch
    ) {
      return 'stale'
    }

    // 捕获 500 / 其他错误
    const message = t('commitHistory.snackbar.commitListFail', {
      status: err.response?.status || '',
      message: err.response?.data || err
    })
    loadError.value = message
    loadErrorKind.value = 'commits'
    snackbar.message = message
    snackbar.show = true
    heatmapAuthors.value = [] // 出错时清理作者列表
    pendingPageSize.value = filter.pageSize
    return 'error'
  } finally {
    if (requestSequence === commitRequestSequence) isLoading.value = false
  }
}

async function changePage(p: number) {
  const lastPage = Math.max(totalPages.value, 1)
  const nextPage = Math.min(Math.max(1, p), lastPage)
  if (nextPage === filter.page || isLoading.value) return
  commits.value = []
  heatmapAuthors.value = []
  await fetchCommits({ preserveSelection: true, page: nextPage })
}

async function changePageSize() {
  const nextPageSize = Number(pendingPageSize.value)
  if (!Number.isFinite(nextPageSize) || nextPageSize === filter.pageSize || isLoading.value) return
  commits.value = []
  heatmapAuthors.value = []
  await fetchCommits({ preserveSelection: true, page: 1, pageSize: nextPageSize })
}

function retryLoad() {
  if (loadErrorKind.value === 'repos') {
    fetchRepos()
    return
  }
  fetchCommits()
}

function onSearch() {
  filter.page = 1
  total.value = 0
  commits.value = []
  isLoading.value = false
  fetchCommits()
  saveRepoSelection()
}

// ========= 作者马甲相关函数 =========
// 加载作者马甲配置
async function loadAuthorNameMap() {
  try {
    const response = await getConfig()
    if (response.status === 200 && response.data && response.data.authorNameMap) {
      authorNameMap.value = response.data.authorNameMap
    }
  } catch (error) {
    console.error('加载作者马甲配置失败:', error)
    showLocalSnackbar(t('commitHistory.snackbar.authorMapLoadFail'), 'error')
  }
}

// 打开作者马甲设置对话框
function openAuthorMapDialog() {
  showAuthorMapDialog.value = true
}

// 关闭作者马甲设置对话框
function closeAuthorMapDialog() {
  showAuthorMapDialog.value = false
  // 重置新增表单
  newAuthorMapping.original = ''
  newAuthorMapping.alias = ''
}

// 添加作者马甲映射
function addAuthorMapping() {
  if (!newAuthorMapping.original || !newAuthorMapping.alias) {
    showLocalSnackbar(t('commitHistory.snackbar.fillAuthorMapping'), 'warning')
    return
  }

  if (authorNameMap.value[newAuthorMapping.original]) {
    showLocalSnackbar(t('commitHistory.snackbar.authorAlreadyMapped'), 'warning')
    return
  }

  authorNameMap.value[newAuthorMapping.original] = newAuthorMapping.alias

  // 重置表单
  newAuthorMapping.original = ''
  newAuthorMapping.alias = ''

  showLocalSnackbar(t('commitHistory.snackbar.addOk'), 'success')
}

// 编辑作者马甲映射
function editAuthorMapping(original: string, alias: string) {
  editingAuthor.original = original
  editingAuthor.alias = alias
  showEditAuthorDialog.value = true
}

// 更新作者马甲映射
function updateAuthorMapping() {
  if (!editingAuthor.alias) {
    showLocalSnackbar(t('commitHistory.snackbar.fillVestName'), 'warning')
    return
  }

  authorNameMap.value[editingAuthor.original] = editingAuthor.alias
  showEditAuthorDialog.value = false

  // 重置编辑表单
  editingAuthor.original = ''
  editingAuthor.alias = ''

  showLocalSnackbar(t('commitHistory.snackbar.updateOk'), 'success')
}

// 删除作者马甲映射
function deleteAuthorMapping(original: string) {
  delete authorNameMap.value[original]
  showLocalSnackbar(t('commitHistory.snackbar.deleteOk'), 'success')
}

// 保存作者马甲配置
async function saveAuthorMap() {
  isSavingAuthorMap.value = true
  try {
    // 先获取当前配置
    const currentConfigResponse = await getConfig()
    let currentConfig = {}

    if (currentConfigResponse.status === 200 && currentConfigResponse.data) {
      currentConfig = currentConfigResponse.data
    }

    // 更新authorNameMap
    const updatedConfig = {
      ...currentConfig,
      authorNameMap: authorNameMap.value
    }

    // 保存配置
    const response = await updateConfig(updatedConfig)

    if (response.status === 200) {
      showLocalSnackbar(t('commitHistory.snackbar.saveOk'), 'success')
      closeAuthorMapDialog()
    } else {
      showLocalSnackbar(t('commitHistory.snackbar.saveFail'), 'error')
    }
  } catch (error) {
    console.error('保存作者马甲配置失败:', error)
    showLocalSnackbar(t('commitHistory.snackbar.saveFail'), 'error')
  } finally {
    isSavingAuthorMap.value = false
  }
}

// ========= 热力图相关函数 =========
// 生成热力图
async function generateHeatmapWithOptions() {
  if (filter.repoID == null) {
    showLocalSnackbar(t('commitHistory.snackbar.pickRepo'), 'warning')
    return
  }

  if (heatmapType.value === 'selected' && selectedHeatmapAuthors.value.length === 0) {
    showLocalSnackbar(t('commitHistory.heatmap.pickAtLeastOne'), 'warning')
    return
  }

  isGeneratingHeatmap.value = true
  showHeatmapDialog.value = false

  try {
    showLocalSnackbar(t('commitHistory.snackbar.heatmapStart'), 'info')
    const repoId = filter.repoID

    // 根据选择类型确定作者参数
    let authorName: string | undefined = undefined
    if (heatmapType.value === 'selected') {
      // 如果只选择了一个作者，传递单个作者名
      // 如果选择了多个作者，这里可能需要调整API来支持多个作者
      authorName =
        selectedHeatmapAuthors.value.length === 1
          ? selectedHeatmapAuthors.value[0]
          : selectedHeatmapAuthors.value.join(',')
    }

    const repoName =
      repos.value.find((r) => r.id === filter.repoID)?.name ||
      t('commitHistory.page.repositoryFallback')
    const title =
      heatmapType.value === 'all'
        ? t('commitHistory.heatmap.reportTitleAll', { repo: repoName })
        : t('commitHistory.heatmap.reportTitleSelected', {
            repo: repoName,
            authors: formatAuthorList(selectedHeatmapAuthors.value)
          })

    const startTime = filter.start ? new Date(filter.start).toISOString().split('T')[0] : undefined
    const endTime = filter.end ? new Date(filter.end).toISOString().split('T')[0] : undefined

    const res = await generateHeatmap(
      repoId || 0,
      authorName || '',
      title,
      undefined,
      undefined,
      startTime || '',
      endTime || ''
    )

    if (res.status === 200) {
      showLocalSnackbar(t('commitHistory.snackbar.heatmapOk'), 'success')
    } else {
      showLocalSnackbar(t('commitHistory.snackbar.heatmapFail'), 'error')
    }
  } catch (e: any) {
    console.error('生成热力图失败:', e)
    showLocalSnackbar(
      t('commitHistory.snackbar.heatmapFailWithErr', {
        message: e.response?.data?.message || e.message || t('commitHistory.snackbar.unknownError')
      }),
      'error'
    )
  } finally {
    isGeneratingHeatmap.value = false
  }
}

// 关闭热力图选择对话框
function closeHeatmapDialog() {
  showHeatmapDialog.value = false
  selectedHeatmapAuthors.value = []
  heatmapType.value = 'all'
}

// ========= 仓库报刊相关函数 =========
// 打开仓库报刊确认对话框
function openWeeklyReportDialog() {
  if (filter.repoID == null) {
    showLocalSnackbar(t('commitHistory.snackbar.pickRepo'), 'warning')
    return
  }

  // 重置选择状态
  weeklyReportTimeRange.value = 'week'

  // 如果有当前筛选的日期范围，默认选择它
  if (filter.start && filter.end) {
    weeklyReportTimeRange.value = 'current'
  }

  showWeeklyReportDialog.value = true
}

// 关闭仓库报刊确认对话框
function closeWeeklyReportDialog() {
  showWeeklyReportDialog.value = false
  weeklyReportTimeRange.value = 'week'
}

// 获取当前仓库名称
function getCurrentRepoName() {
  if (filter.repoID == null) return t('commitHistory.page.notSelected')
  const repo = repos.value.find((r) => r.id === filter.repoID)
  return repo ? formatRepoTitle(repo) : t('commitHistory.page.unknownRepository')
}

// 确认生成仓库报刊
async function generateWeeklyReportConfirm() {
  if (filter.repoID == null) {
    showLocalSnackbar(t('commitHistory.snackbar.pickRepo'), 'warning')
    return
  }

  // 计算时间范围
  let startTime: string | undefined
  let endTime: string | undefined

  const now = new Date()
  const today = now.toISOString().split('T')[0]

  switch (weeklyReportTimeRange.value) {
    case 'current':
      if (!filter.start || !filter.end) {
        showLocalSnackbar(t('commitHistory.snackbar.pickDateRange'), 'warning')
        return
      }
      // 确保日期格式为YYYY-MM-DD
      startTime = new Date(filter.start).toISOString().split('T')[0]
      endTime = new Date(filter.end).toISOString().split('T')[0]
      break
    case 'week':
      const weekAgo = new Date(now.getTime() - 7 * 24 * 60 * 60 * 1000)
      startTime = weekAgo.toISOString().split('T')[0]
      endTime = today
      break
    case 'month':
      const monthAgo = new Date(now.getTime() - 30 * 24 * 60 * 60 * 1000)
      startTime = monthAgo.toISOString().split('T')[0]
      endTime = today
      break
  }

  // 关闭对话框
  closeWeeklyReportDialog()

  // 设置分析报告相关数据并打开弹窗
  analysisCommitRecord.value = null // 周刊不需要提交记录
  analysisRepoID.value = filter.repoID.toString()
  analysisTargetPath.value = '' // 周刊分析整个仓库
  analysisScopeText.value = t('commitHistory.weeklyDialog.scope', {
    repo: getCurrentRepoName()
  })
  analysisWholeRepo.value = true
  analysisApi.value = 'weeklyReport' // 新的API枚举
  analysisCount.value = 1

  // 设置时间范围参数
  analysisStartTime.value = startTime
  analysisEndTime.value = endTime

  showAnalysisModal.value = true

  showLocalSnackbar(
    t('commitHistory.snackbar.weeklyStart', { start: startTime, end: endTime }),
    'info'
  )
}

// ========= 监听仓库变更，拉分支并刷新列表 =========
watch(
  () => filter.repoID,
  async (newRepoID, oldRepoID) => {
    if (newRepoID !== oldRepoID && newRepoID != null) {
      branchRequestSequence += 1
      invalidateCommitRequests()
      filter.page = 1
      total.value = 0
      commits.value = []
      branchOptions.value = []
      selectedCommits.value = [] // 清理多选状态
      isLoading.value = false
      // 每次选仓库都刷新分支列表
      await ensureBranch(newRepoID)
      // 可选：切换仓库后自动触发一次搜索，重置页码
    }
  }
)

// ========= 监听分支变更，重置页码并刷新列表 =========
/* 1️⃣  watch 分支变化时立即持久化  */
watch(
  () => filter.branch,
  (newBranch, oldBranch) => {
    if (newBranch && newBranch !== oldBranch) {
      filter.page = 1
      total.value = 0
      commits.value = []
      selectedCommits.value = []
      isLoading.value = false
      fetchCommits()
    }
  }
)
</script>

<style scoped>
.commit-review {
  width: 100%;
  height: 100%;
  min-height: 0;
  padding: clamp(var(--gh-space-4), 2vw, var(--gh-space-8));
  overflow-y: auto;
  overscroll-behavior-y: contain;
  color: var(--gh-text-2);
  background: var(--gh-bg-0);
  font-family: var(--gh-font-sans);
}

.commit-review__overview {
  width: min(100%, 1800px);
  margin: auto;
}

.commit-review__hero {
  display: flex;
  align-items: flex-end;
  justify-content: space-between;
  gap: var(--gh-space-8);
  padding: var(--gh-space-2) 0 var(--gh-space-6);
}

.commit-review__intro {
  max-width: 68ch;
}

.commit-review__intro h1,
.commit-review__intro > p,
.commit-review__eyebrow,
.commit-review__context,
.commit-review__selection-hint,
.commit-review__pagination p {
  margin: 0;
}

.commit-review__eyebrow {
  display: inline-flex;
  align-items: center;
  gap: var(--gh-space-2);
  color: var(--gh-brand);
  font-size: var(--gh-text-xs);
  font-weight: var(--gh-weight-semibold);
  letter-spacing: 0.08em;
  text-transform: uppercase;
}

.commit-review__intro h1 {
  margin-top: var(--gh-space-2);
  color: var(--gh-text-1);
  font-size: var(--gh-text-2xl);
  font-weight: var(--gh-weight-semibold);
  line-height: var(--gh-leading-tight);
  letter-spacing: -0.025em;
}

.commit-review__intro > p:last-child {
  margin-top: var(--gh-space-2);
  color: var(--gh-text-3);
  font-size: var(--gh-text-sm);
  line-height: var(--gh-leading-normal);
}

.commit-review__context {
  display: flex;
  max-width: 56%;
  flex-wrap: wrap;
  justify-content: flex-end;
  gap: var(--gh-space-2);
}

.commit-review__context span {
  display: inline-flex;
  min-height: 30px;
  align-items: center;
  gap: var(--gh-space-1);
  max-width: 260px;
  padding: 0 var(--gh-space-3);
  overflow: hidden;
  color: var(--gh-text-3);
  background: var(--gh-bg-1);
  border: 1px solid var(--gh-border-subtle);
  border-radius: var(--gh-radius-full);
  font-size: var(--gh-text-xs);
  text-overflow: ellipsis;
  white-space: nowrap;
}

.commit-review__filters,
.commit-review__table-shell {
  background: var(--gh-bg-1);
  border: 1px solid var(--gh-border-subtle);
  border-radius: var(--gh-radius-lg);
  box-shadow: var(--gh-shadow-sm);
}

.commit-review__filters {
  padding: var(--gh-space-4);
}

.commit-review__filter-grid {
  display: grid;
  grid-template-columns: repeat(5, minmax(140px, 1fr)) auto;
  gap: var(--gh-space-3);
  align-items: end;
}

.commit-review__field {
  display: flex;
  min-width: 0;
  flex-direction: column;
  gap: var(--gh-space-1);
  color: var(--gh-text-3);
  font-size: var(--gh-text-xs);
  font-weight: var(--gh-weight-medium);
}

.commit-review__field input,
.commit-review__field select,
.commit-review__pagination select {
  width: 100%;
  min-height: 40px;
  padding: 0 var(--gh-space-3);
  color: var(--gh-text-1);
  background: var(--gh-bg-0);
  border: 1px solid var(--gh-border);
  border-radius: var(--gh-radius-md);
  font: inherit;
  font-size: var(--gh-text-sm);
  transition:
    border-color var(--gh-duration-normal) var(--gh-ease),
    box-shadow var(--gh-duration-normal) var(--gh-ease),
    background var(--gh-duration-normal) var(--gh-ease);
}

.commit-review__field input:hover,
.commit-review__field select:hover,
.commit-review__pagination select:hover {
  border-color: var(--gh-border-strong);
}

.commit-review__field input:focus-visible,
.commit-review__field select:focus-visible,
.commit-review__pagination select:focus-visible {
  background: var(--gh-bg-0);
  border-color: var(--gh-brand);
  outline: 0;
  box-shadow: 0 0 0 3px var(--gh-brand-subtle);
}

.commit-review__field input:disabled,
.commit-review__field select:disabled {
  color: var(--gh-text-4);
  background: var(--gh-bg-2);
  cursor: not-allowed;
}

.commit-review__filter-actions,
.commit-review__selection,
.commit-review__actions,
.commit-review__row-actions,
.commit-review__page-controls {
  display: flex;
  align-items: center;
}

.commit-review__filter-actions {
  gap: var(--gh-space-2);
}

.commit-review__button,
.commit-review__icon-button,
.commit-review__row-action,
.commit-review__more summary,
.commit-review__more-menu button,
.commit-review__row-more-trigger,
.commit-review__row-more-menu button,
.commit-review__page-controls button {
  font: inherit;
  cursor: pointer;
}

.commit-review__button {
  display: inline-flex;
  min-height: 40px;
  align-items: center;
  justify-content: center;
  gap: var(--gh-space-2);
  padding: 0 var(--gh-space-4);
  border: 1px solid transparent;
  border-radius: var(--gh-radius-md);
  font-size: var(--gh-text-sm);
  font-weight: var(--gh-weight-medium);
  white-space: nowrap;
  transition:
    color var(--gh-duration-normal) var(--gh-ease),
    background var(--gh-duration-normal) var(--gh-ease),
    border-color var(--gh-duration-normal) var(--gh-ease),
    transform var(--gh-duration-fast) var(--gh-ease);
}

.commit-review__button.is-primary {
  color: var(--gh-bg-0);
  background: var(--gh-brand);
  border-color: var(--gh-brand);
}

.commit-review__button.is-primary:hover:not(:disabled) {
  background: var(--gh-brand-hover);
  border-color: var(--gh-brand-hover);
}

.commit-review__button.is-ghost {
  color: var(--gh-text-2);
  background: var(--gh-bg-0);
  border-color: var(--gh-border);
}

.commit-review__button.is-ghost:hover:not(:disabled) {
  color: var(--gh-text-1);
  background: var(--gh-bg-2);
  border-color: var(--gh-border-strong);
}

.commit-review__button:active:not(:disabled) {
  transform: scale(0.98);
}

.commit-review__button:disabled,
.commit-review__more-menu button:disabled,
.commit-review__page-controls button:disabled {
  color: var(--gh-text-4);
  background: var(--gh-bg-2);
  border-color: var(--gh-border-subtle);
  cursor: not-allowed;
}

.commit-review__button:focus-visible,
.commit-review__more summary:focus-visible,
.commit-review__more-menu button:focus-visible,
.commit-review__row-action:focus-visible,
.commit-review__row-more-trigger:focus-visible,
.commit-review__row-more-menu button:focus-visible,
.commit-review__page-controls button:focus-visible,
.commit-review__table input:focus-visible {
  outline: 2px solid var(--gh-brand);
  outline-offset: 2px;
}

.commit-review__actions {
  position: relative;
  justify-content: space-between;
  gap: var(--gh-space-4);
  min-height: 64px;
  padding: var(--gh-space-3) 0;
}

.commit-review__error {
  display: grid;
  grid-template-columns: 36px minmax(0, 1fr) auto;
  gap: var(--gh-space-3);
  align-items: center;
  margin-top: var(--gh-space-3);
  padding: var(--gh-space-3) var(--gh-space-4);
  color: var(--gh-text-2);
  background: var(--gh-error-subtle);
  border: 1px solid color-mix(in oklch, var(--gh-error) 30%, var(--gh-border));
  border-radius: var(--gh-radius-md);
}

.commit-review__error > span {
  display: grid;
  width: 32px;
  height: 32px;
  place-items: center;
  color: var(--gh-error);
  background: var(--gh-bg-0);
  border-radius: var(--gh-radius-full);
  font-size: 18px;
}

.commit-review__error h2,
.commit-review__error p {
  margin: 0;
}

.commit-review__error h2 {
  color: var(--gh-text-1);
  font-size: var(--gh-text-sm);
  font-weight: var(--gh-weight-semibold);
}

.commit-review__error p {
  margin-top: 2px;
  color: var(--gh-text-3);
  font-size: var(--gh-text-xs);
  overflow-wrap: anywhere;
}

.commit-review__selection {
  gap: var(--gh-space-2);
}

.commit-review__selection > span {
  min-width: 104px;
  color: var(--gh-brand);
  font-size: var(--gh-text-sm);
  font-weight: var(--gh-weight-medium);
}

.commit-review__selection-hint {
  display: inline-flex;
  align-items: center;
  gap: var(--gh-space-2);
  color: var(--gh-text-3);
  font-size: var(--gh-text-sm);
}

.commit-review__more {
  position: relative;
}

.commit-review__more summary {
  display: inline-flex;
  min-height: 40px;
  align-items: center;
  justify-content: center;
  gap: var(--gh-space-2);
  padding: 0 var(--gh-space-3);
  color: var(--gh-text-2);
  background: var(--gh-bg-0);
  border: 1px solid var(--gh-border);
  border-radius: var(--gh-radius-md);
  font-size: var(--gh-text-sm);
  font-weight: var(--gh-weight-medium);
  list-style: none;
  user-select: none;
}

.commit-review__more summary::-webkit-details-marker {
  display: none;
}

.commit-review__more[open] summary,
.commit-review__more summary:hover {
  color: var(--gh-text-1);
  background: var(--gh-bg-2);
  border-color: var(--gh-border-strong);
}

.commit-review__more-menu,
.commit-review__row-more-menu {
  display: flex;
  min-width: 230px;
  flex-direction: column;
  gap: 2px;
  padding: var(--gh-space-2);
  background: var(--gh-bg-0);
  border: 1px solid var(--gh-border);
  border-radius: var(--gh-radius-md);
  box-shadow: var(--gh-shadow-lg);
}

.commit-review__more-menu {
  position: absolute;
  z-index: var(--gh-z-dropdown);
  top: calc(100% + var(--gh-space-1));
  right: 0;
}

.commit-review__more-menu button,
.commit-review__row-more-menu button {
  display: flex;
  min-height: 38px;
  align-items: center;
  gap: var(--gh-space-2);
  padding: 0 var(--gh-space-3);
  color: var(--gh-text-2);
  background: transparent;
  border: 0;
  border-radius: var(--gh-radius-sm);
  font-size: var(--gh-text-sm);
  text-align: left;
}

.commit-review__more-menu button:hover:not(:disabled),
.commit-review__row-more-menu button:hover {
  color: var(--gh-text-1);
  background: var(--gh-bg-2);
}

.commit-review__table-shell {
  overflow: visible;
}

.commit-review__table-scroll {
  overflow: auto;
  border-radius: var(--gh-radius-lg) var(--gh-radius-lg) 0 0;
}

.commit-review__table {
  width: 100%;
  min-width: 1120px;
  border-spacing: 0;
  border-collapse: separate;
  table-layout: fixed;
  color: var(--gh-text-2);
  font-size: var(--gh-text-sm);
}

.commit-review__table col.is-select {
  width: 48px;
}

.commit-review__table col.is-hash {
  width: 112px;
}

.commit-review__table col.is-time {
  width: 188px;
}

.commit-review__table col.is-author {
  width: 230px;
}

.commit-review__table col.is-actions {
  width: 196px;
}

.commit-review__table th,
.commit-review__table td {
  height: 58px;
  padding: 0 var(--gh-space-4);
  overflow: visible;
  border-bottom: 1px solid var(--gh-border-subtle);
  text-align: left;
  vertical-align: middle;
}

.commit-review__table th {
  position: sticky;
  z-index: 2;
  top: 0;
  height: 42px;
  color: var(--gh-text-3);
  background: var(--gh-bg-1);
  font-size: var(--gh-text-xs);
  font-weight: var(--gh-weight-semibold);
  letter-spacing: 0.025em;
}

.commit-review__table tbody tr {
  background: var(--gh-bg-0);
  transition: background var(--gh-duration-normal) var(--gh-ease);
}

.commit-review__table tbody tr:hover {
  background: var(--gh-bg-2);
}

.commit-review__table tbody tr.is-selected {
  background: var(--gh-brand-subtle);
}

.commit-review__table tbody:last-child tr:last-child td {
  border-bottom: 0;
}

.commit-review__select-cell {
  padding: 0 var(--gh-space-3) !important;
  text-align: center !important;
}

.commit-review__table input[type='checkbox'] {
  width: 16px;
  height: 16px;
  accent-color: var(--gh-brand);
  cursor: pointer;
}

.commit-review__hash {
  display: inline-flex;
  padding: 3px var(--gh-space-2);
  color: var(--gh-brand);
  background: var(--gh-brand-subtle);
  border: 1px solid var(--gh-brand-muted);
  border-radius: var(--gh-radius-sm);
  font-family: var(--gh-font-mono);
  font-size: var(--gh-text-xs);
}

.commit-review__table time,
.commit-review__author,
.commit-review__message {
  display: block;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.commit-review__table time,
.commit-review__author {
  color: var(--gh-text-3);
  font-size: var(--gh-text-xs);
}

.commit-review__message {
  color: var(--gh-text-1);
  font-weight: var(--gh-weight-medium);
}

.commit-review__row-actions {
  justify-content: flex-end;
  gap: var(--gh-space-1);
}

.commit-review__row-action {
  display: inline-flex;
  min-height: 34px;
  align-items: center;
  gap: var(--gh-space-1);
  padding: 0 var(--gh-space-3);
  color: var(--gh-text-2);
  background: transparent;
  border: 1px solid var(--gh-border);
  border-radius: var(--gh-radius-md);
  font-size: var(--gh-text-xs);
  font-weight: var(--gh-weight-medium);
}

.commit-review__row-action.is-review {
  color: var(--gh-brand);
  background: var(--gh-brand-subtle);
  border-color: var(--gh-brand-muted);
}

.commit-review__row-action:hover:not(:disabled) {
  color: var(--gh-text-1);
  background: var(--gh-bg-2);
  border-color: var(--gh-border-strong);
}

.commit-review__row-more-trigger {
  display: grid;
  width: 36px;
  height: 34px;
  place-items: center;
  padding: 0;
  color: var(--gh-text-2);
  background: transparent;
  border: 1px solid var(--gh-border);
  border-radius: var(--gh-radius-md);
  font-size: 18px;
}

.commit-review__row-more-trigger:hover,
.commit-review__row-more-trigger[aria-expanded='true'] {
  color: var(--gh-text-1);
  background: var(--gh-bg-2);
  border-color: var(--gh-border-strong);
}

.commit-review__row-more-menu {
  min-width: 180px;
}

.commit-review__skeleton-row span {
  display: block;
  width: 76%;
  height: 10px;
  background: var(--gh-bg-2);
  border-radius: var(--gh-radius-full);
  animation: commit-review-pulse 1.2s ease-in-out infinite alternate;
}

.commit-review__skeleton-row td:nth-child(5) span {
  width: 92%;
}

@keyframes commit-review-pulse {
  from {
    opacity: 0.45;
  }
  to {
    opacity: 1;
  }
}

.commit-review__empty {
  display: flex;
  min-height: 300px;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  padding: var(--gh-space-8);
  text-align: center;
}

.commit-review__empty > .mdi {
  margin-bottom: var(--gh-space-3);
  color: var(--gh-text-4);
  font-size: 42px;
}

.commit-review__empty h2,
.commit-review__empty p {
  margin: 0;
}

.commit-review__empty h2 {
  color: var(--gh-text-1);
  font-size: var(--gh-text-lg);
  font-weight: var(--gh-weight-semibold);
}

.commit-review__empty p {
  max-width: 48ch;
  margin: var(--gh-space-2) 0 var(--gh-space-5);
  color: var(--gh-text-3);
  font-size: var(--gh-text-sm);
  line-height: var(--gh-leading-normal);
}

.commit-review__pagination {
  display: grid;
  grid-template-columns: 1fr auto 1fr;
  gap: var(--gh-space-4);
  align-items: center;
  min-height: 58px;
  padding: var(--gh-space-2) var(--gh-space-4);
  color: var(--gh-text-3);
  background: var(--gh-bg-1);
  border-top: 1px solid var(--gh-border-subtle);
  border-radius: 0 0 var(--gh-radius-lg) var(--gh-radius-lg);
  font-size: var(--gh-text-xs);
}

.commit-review__pagination label {
  display: flex;
  align-items: center;
  gap: var(--gh-space-2);
}

.commit-review__pagination select {
  width: 72px;
  min-height: 34px;
  padding: 0 var(--gh-space-2);
}

.commit-review__page-controls {
  justify-self: end;
  gap: var(--gh-space-2);
  font-variant-numeric: tabular-nums;
}

.commit-review__page-controls button {
  display: grid;
  width: 34px;
  height: 34px;
  place-items: center;
  color: var(--gh-text-2);
  background: var(--gh-bg-0);
  border: 1px solid var(--gh-border);
  border-radius: var(--gh-radius-md);
  font-size: 18px;
}

.commit-review__page-controls button:hover:not(:disabled) {
  color: var(--gh-text-1);
  background: var(--gh-bg-2);
  border-color: var(--gh-border-strong);
}

@media (max-width: 1500px) {
  .commit-review__filter-grid {
    grid-template-columns: repeat(3, minmax(180px, 1fr));
  }

  .commit-review__filter-actions {
    justify-content: flex-end;
  }
}

@media (max-width: 900px) {
  .commit-review {
    padding: var(--gh-space-4);
  }

  .commit-review__hero {
    align-items: flex-start;
    flex-direction: column;
    gap: var(--gh-space-4);
  }

  .commit-review__context {
    max-width: 100%;
    justify-content: flex-start;
  }

  .commit-review__filter-grid {
    grid-template-columns: repeat(2, minmax(0, 1fr));
  }

  .commit-review__filter-actions {
    grid-column: 1 / -1;
  }

  .commit-review__selection {
    flex-wrap: wrap;
  }
}

@media (max-width: 620px) {
  .commit-review {
    padding: var(--gh-space-3);
  }

  .commit-review__intro h1 {
    font-size: var(--gh-text-xl);
  }

  .commit-review__filter-grid {
    grid-template-columns: 1fr;
  }

  .commit-review__filter-actions {
    grid-column: 1;
  }

  .commit-review__actions,
  .commit-review__pagination {
    align-items: stretch;
    grid-template-columns: 1fr;
  }

  .commit-review__actions {
    flex-direction: column;
  }

  .commit-review__error {
    grid-template-columns: 36px minmax(0, 1fr);
  }

  .commit-review__error .commit-review__button {
    grid-column: 1 / -1;
  }

  .commit-review__selection,
  .commit-review__selection-hint,
  .commit-review__more,
  .commit-review__more summary {
    width: 100%;
  }

  .commit-review__selection > .commit-review__button {
    flex: 1;
  }

  .commit-review__pagination {
    display: grid;
  }

  .commit-review__pagination p {
    text-align: left;
  }

  .commit-review__page-controls {
    justify-self: start;
  }
}

@media (prefers-reduced-motion: reduce) {
  .commit-review *,
  .commit-review *::before,
  .commit-review *::after {
    scroll-behavior: auto !important;
    transition: none !important;
    animation: none !important;
  }
}

:deep(.v-card) {
  width: 100%;
  color: var(--gh-text-2);
  background: var(--gh-bg-0);
  border: 1px solid var(--gh-border-subtle);
  border-radius: var(--gh-radius-lg) !important;
  box-shadow: var(--gh-shadow-lg) !important;
}

:deep(.v-card-title) {
  color: var(--gh-text-1);
  font-family: var(--gh-font-sans);
  font-weight: var(--gh-weight-semibold);
}
</style>
